// Story 3-1 AC-14 (T2-012): the hand-end view with the biggest reveal the contract sizes for — 5 LLM bots x 14
// decisions x 200 ja characters of thought (70 decisions) plus bot chat — encodes within the 65,536 B envelope limit
// for every recipient once reveal_budget has trimmed it, so the sender-side guard drops nothing (no
// E-PROTO-TOO-LARGE); and without the budget it would not have fit (the test would catch a removed trim).
import { describe, expect, it } from 'vitest';
import { cardString } from '@checky/engine';
import { projectView, verifyView } from '@checky/engine/projection';
import { MAX_ENVELOPE_BYTES, encodeEnvelope, envelope, type BotReveal, type WorkerOutbound } from '@checky/engine/protocol';
import { REVEAL_BUDGET_BYTES, trimReveals, viewerOfConn, type TableState } from '@checky/engine/table';
import { Friend } from '../../../packages/engine/test/helpers/friend';
import { llmBot } from '../../../packages/engine/test/helpers/table';
import { createPeerExit } from './shell';

const JA200 = 'わたしはこのてをコールします。'.repeat(14).slice(0, 200);
const METRICS = { equity: 0.4321, opponents: 5, method: 'mc' as const, samples: 1000, halfWidth95: 0.0307, exact: false, potOdds: [12_500, 4000] as [number, number], required: 0.2424, spr: 7.25, position: 'UTG+1', inPosition: false };

/** A finished friend hand with `bots` LLM bots (and `guest` optionally seated), its reveal replaced by the max case. */
function finished(bots: number, guest: boolean): { table: TableState; raw: BotReveal[] } {
  const f = new Friend({ seatCount: 1 + bots + (guest ? 1 : 0) }, `reveal-size-${bots}`);
  if (guest) f.hello('c1');
  for (let i = 0; i < bots; i += 1) f.cmd({ t: 'ADD_BOT', seat: null, bot: llmBot(`Claude ${i + 1}`, { model: 'claude-sonnet-5-5' }) });
  f.cmd({ t: 'START' });
  f.playUntil((t) => t.phase === 'BETWEEN_HANDS' && t.hand?.street === 'COMPLETE');
  const hand = f.table.hand!;
  const raw: BotReveal[] = hand.seats
    .filter((p) => f.table.seats[p.seat]?.kind === 'bot')
    .map((p) => ({
      seat: p.seat,
      name: f.table.seats[p.seat]!.nick,
      engine: 'llm',
      provider: 'anthropic',
      model: 'claude-sonnet-5-5',
      style: 'balanced',
      holeCards: [cardString(p.hole[0]), cardString(p.hole[1])],
      decisions: Array.from({ length: 14 }, (_, k) => ({ actionIndex: k * 6 + p.seat, street: 'RIVER' as const, action: 'call' as const, amount: 4000 * (k + 1), thought: JA200, metrics: METRICS, fallback: false, fallbackCode: null })),
      chat: Array.from({ length: 14 }, (_, k) => ({ actionIndex: k * 6 + p.seat, text: 'ふふ、まだまだ'.repeat(17).slice(0, 120) })),
    }));
  return { table: { ...f.table, bots: { ...f.table.bots, reveals: trimReveals(raw, REVEAL_BUDGET_BYTES) } }, raw };
}

describe('AC-14 the trimmed reveal fits the wire for every recipient', () => {
  it('5 LLM bots + the host: 70 x 200 ja thoughts + chat -> the host view encodes <= 65,536 B (it would not untrimmed)', () => {
    const { table, raw } = finished(5, false);
    const viewer = { kind: 'seat' as const, seat: 0 };
    const view = projectView(table, viewer);
    expect(() => verifyView(view, table, viewer)).not.toThrow();
    expect(view.result!.botReveals.flatMap((r) => r.decisions)).toHaveLength(70);
    const bytes = encodeEnvelope(envelope('H.VIEW', 1, { view })).byteLength;
    const untrimmed = encodeEnvelope(envelope('H.VIEW', 1, { view: projectView({ ...table, bots: { ...table.bots, reveals: raw } }, viewer) })).byteLength;
    console.log(`[reveal-size] host H.VIEW ${bytes} B (untrimmed ${untrimmed} B, limit ${MAX_ENVELOPE_BYTES})`);
    expect(untrimmed).toBeGreaterThan(MAX_ENVELOPE_BYTES);
    expect(bytes).toBeLessThanOrEqual(MAX_ENVELOPE_BYTES);
    // Cards, numbers and metrics are the raw ones; only thoughts (and, if needed, chat) were shortened.
    for (const [i, r] of view.result!.botReveals.entries()) {
      expect(r.holeCards).toEqual(raw[i]!.holeCards);
      expect(r.decisions.map((d) => ({ ...d, thought: '' }))).toEqual(raw[i]!.decisions.map((d) => ({ ...d, thought: '' })));
    }
  });

  it('4 LLM bots + host + a guest: the guest-bound H.VIEW goes out (one W.OUT, no E-PROTO-TOO-LARGE); every viewer the same reveal', () => {
    const { table } = finished(4, true);
    const posted: WorkerOutbound[] = [];
    const exit = createPeerExit({ post: (m) => void posted.push(m), project: projectView, table: () => table, viewerOf: (conn) => viewerOfConn(table, conn), onError: (code) => void posted.push({ t: 'W.ERROR', code }) });
    exit.emitToPeer('c1', { t: 'H.VIEW' });
    expect(posted.map((m) => m.t)).toEqual(['W.OUT']);
    const out = posted[0] as Extract<WorkerOutbound, { to: string[] }>;
    expect(out.bytes.byteLength).toBeLessThanOrEqual(MAX_ENVELOPE_BYTES);
    const guestView = projectView(table, { kind: 'seat', seat: 1 });
    expect(guestView.result!.botReveals).toEqual(projectView(table, { kind: 'seat', seat: 0 }).result!.botReveals);
  });
});
