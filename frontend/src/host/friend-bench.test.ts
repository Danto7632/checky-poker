// Story 2-1 performance item (ADR-0007: one input -> effects, per-recipient projection, verifyView, encoding; p95 <=
// 20 ms with 6 players) for the FRIEND room: the real shell with the host seat and 5 guest conns, 100+ hands. It also
// counts H.VIEW frames that reach a recipient within 16 ms of its previous one, and how many of those came out of
// the SAME drain — story 3-1 AC-17 (view_coalescing, R1-L2): that count must be 0 now (2-1 measured 14.7 % of views
// in the bot room). Players answer 300 ms after the view that gives them the turn (a fast human), so bursts come from
// the room itself, not from a zero-latency test driver. The 16 ms window stays unbuilt (ponytail in shell.ts: trigger =
// 6-player Worker p95 > 20 ms).
import { describe, expect, it } from 'vitest';
import { PROTOCOL_VERSION, type Envelope, type PlayerView, type TableConfig, type WorkerInbound, type WorkerOutbound } from '@checky/engine/protocol';
import { createSeededRng } from '@checky/engine/util';
import { HOST, ruleBot, tableConfig } from '../../../packages/engine/test/helpers/table';
import { createShell } from './shell';
import type { TimerPort } from './timers';

const REACT_MS = 300;
const BURST_MS = 16;

const TABLES = [
  { name: 'host + 5 guests', guests: ['c1', 'c2', 'c3', 'c4', 'c5'], bots: 0 },
  { name: 'host + 3 guests + 2 rule bots', guests: ['c1', 'c2', 'c3'], bots: 2 },
] as const;

describe('Worker processing time, friend room (ADR-0007, 6 players)', () => {
  it.each(TABLES)('$name: p95 of per-input processing over 100 hands, and H.VIEW bursts within 16 ms per recipient', ({ name, guests, bots }) => {
    const due = new Map<string, { at: number; fire: () => void }>();
    let now = 0;
    const timers: TimerPort = {
      start: (id, ms, fire) => due.set(id, { at: now + ms, fire }),
      cancel: (id) => due.delete(id),
      cancelAll: () => due.clear(),
    };
    const outbox: WorkerOutbound[] = [];
    const shell = createShell({ acceptTestSeed: false, timers, rng: createSeededRng('friend-bench'), clock: { nowMs: () => now }, post: (msg) => void outbox.push(msg) });
    const durations: number[] = [];
    const lastViewAt = new Map<string, number>();
    const problems: string[] = [];
    const cseq = new Map<string, number>();
    const stats = { views: 0, guestViews: 0, guestBytes: 0, bursts: 0, burstGuestBytes: 0, hands: 0 };
    const burstBy = new Map<string, number>(); // the input that made the second view of a burst
    let source = 'setup';
    let inputNo = 0;
    let sameInput = 0; // bursts whose two views came out of ONE Worker input (one drain)
    const lastViewInput = new Map<string, number>();

    /** One Worker input, timed; reading the outbox afterwards (decoding guest bytes) is the guests' cost, untimed. */
    const timed = (fn: () => void): void => {
      inputNo += 1;
      const t0 = performance.now();
      fn();
      durations.push(performance.now() - t0);
      drain();
    };
    const guestMsg = (conn: string, t: string, b: object): WorkerInbound => {
      const s = (cseq.get(conn) ?? 0) + 1;
      cseq.set(conn, s);
      return { t: 'W.PEER_IN', conn, env: { v: 1, t, s, b } };
    };
    const input = (msg: WorkerInbound): void => timed(() => shell.handle(msg));

    /** What a player does with a new view, REACT_MS later: act on its turn, refill when busted, resume a pause. */
    function react(who: string, v: PlayerView): void {
      const id = `react:${who}`;
      due.delete(id);
      const local = who === 'local';
      let msg: WorkerInbound | null = null;
      if (v.me.legal && v.hand) {
        const body = { handId: v.hand.handId, turnSeq: v.hand.turnSeq, action: { seat: v.me.seat!, type: v.me.legal.check ? ('check' as const) : ('call' as const) } };
        msg = local ? { t: 'W.CMD', cmd: { t: 'ACT', ...body } } : guestMsg(who, 'G.ACT', body);
      } else if (v.me.canRefill) {
        msg = local ? { t: 'W.CMD', cmd: { t: 'REFILL' } } : guestMsg(who, 'G.REFILL', {});
      } else if (local && v.room.phase === 'PAUSED') {
        msg = { t: 'W.CMD', cmd: { t: 'RESUME' } };
      }
      if (msg !== null) {
        const m = msg;
        due.set(id, { at: now + REACT_MS, fire: () => input(m) });
      }
    }
    function drain(): void {
      for (const msg of outbox.splice(0)) {
        if (msg.t === 'W.ERROR' || msg.t === 'W.FATAL') problems.push(`${msg.t}:${msg.code}`);
        if (msg.t !== 'W.OUT') continue;
        const env: Envelope = msg.to === 'local' ? msg.env : (JSON.parse(new TextDecoder().decode(msg.bytes)) as Envelope);
        if (env.t !== 'H.VIEW') continue;
        for (const who of msg.to === 'local' ? ['local'] : msg.to) {
          stats.views += 1;
          if (msg.to !== 'local') {
            stats.guestViews += 1;
            stats.guestBytes += msg.bytes.byteLength;
          }
          const prev = lastViewAt.get(who);
          if (prev !== undefined && now - prev < BURST_MS) {
            stats.bursts += 1;
            burstBy.set(source, (burstBy.get(source) ?? 0) + 1);
            if (lastViewInput.get(who) === inputNo) sameInput += 1;
            if (msg.to !== 'local') stats.burstGuestBytes += msg.bytes.byteLength; // what coalescing would not send
          }
          lastViewAt.set(who, now);
          lastViewInput.set(who, inputNo);
          if (who === 'local') stats.hands = env.b.view.room.handsPlayed;
          react(who, env.b.view);
        }
      }
    }

    const config: TableConfig = tableConfig('friend', { seatCount: 6, turnSeconds: 30, liveEquity: false, botChatter: false });
    input({ t: 'W.INIT', config, host: HOST });
    input({ t: 'W.ONLINE', online: true });
    for (const conn of guests) input(guestMsg(conn, 'G.HELLO', { proto: PROTOCOL_VERSION, rpk: `rpk${conn}`.padEnd(22, 'A'), nick: `Guest ${conn}`, avatarSeed: 1, lang: 'en' }));
    guests.forEach((conn, i) => input(guestMsg(conn, 'G.TAKE_SEAT', { seat: i + 1, entry: 'now' })));
    for (let i = 0; i < bots; i += 1) input({ t: 'W.CMD', cmd: { t: 'ADD_BOT', seat: null, bot: ruleBot(`Bot${i + 1}`) } });
    input({ t: 'W.CMD', cmd: { t: 'START' } });
    // Event loop: the earliest due item is either a player's answer (an input of its own) or a shell timer (turn,
    // countdown, heartbeat) — a timer firing is a Worker input too, so it is timed the same way.
    for (let guard = 0; stats.hands < 100 && guard < 200_000; guard += 1) {
      const next = [...due.entries()].sort((x, y) => x[1].at - y[1].at)[0];
      if (!next) break;
      due.delete(next[0]);
      now = Math.max(now, next[1].at);
      source = next[0].startsWith('react:') ? 'player' : `timer:${next[0].replace(/[:#-].*$/, '')}`;
      if (next[0].startsWith('react:')) next[1].fire();
      else timed(next[1].fire);
    }

    expect(stats.hands).toBeGreaterThanOrEqual(100);
    expect(problems).toEqual([]);
    durations.sort((a, b) => a - b);
    const p95 = durations[Math.floor(durations.length * 0.95)]!;
    // Printed on every run for the impl-notes; the wall-clock bound is asserted only with CHECKY_BENCH=1 (a loaded CI
    // runner measures the machine, not the Worker — R0 m1, same rule as the practice bench in worker-egress.test.ts).
    const assertBench = import.meta.env.CHECKY_BENCH === '1';
    console.log(
      `[bench] friend (${name}) worker per-input p95 = ${p95.toFixed(3)} ms over ${durations.length} inputs (max ${durations.at(-1)!.toFixed(3)} ms, assert ${assertBench ? 'on' : 'off'}); ` +
        `H.VIEW ${stats.views} (guest ${stats.guestViews}, avg ${Math.round(stats.guestBytes / Math.max(1, stats.guestViews))} B); ` +
        `within ${BURST_MS} ms of the previous view to the same recipient: ${stats.bursts} (${((100 * stats.bursts) / Math.max(1, stats.views)).toFixed(1)} %, by input ${JSON.stringify(Object.fromEntries(burstBy))}, guest bytes ${stats.burstGuestBytes}); superseded views sent out of one drain: ${sameInput}; hands ${stats.hands}`,
    );
    expect(sameInput).toBe(0); // AC-17: one H.VIEW per recipient per drain
    if (assertBench) expect(p95).toBeLessThanOrEqual(20);
    // 100 hands take ~2 s alone but passed the 5 s default under a loaded full suite (5,665 ms, R2 closing round): the
    // same rule as the wall-clock bound above — the run time measures the machine, so it gets room, not a verdict.
  }, 60_000);
});
