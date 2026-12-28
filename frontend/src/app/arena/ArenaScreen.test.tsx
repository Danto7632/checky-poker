// A-02 (3-3 AC-15; SS30-AC2/AC3 screen part, US47 AC3/AC6/AC8, PH-13, MA-R1-06): every seat a bot, cards face up
// from view.arena only, MiniOdds by each seat, the live feed (newest first, street and backup tags, compact chips),
// the HUD chip, no invite / code / "Take a seat" / tallies; E-PROJ-ARENA-DENIED and E-ENG-INVARIANT screens; the
// "Refilled" tag; Stop watching. Fake `arena` scenario (3-1 I-04): Claude to act (LLM), GPT folded with a backup.
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BotReveal, PlayerView } from '@checky/engine/protocol';
import { createFakeClient } from '@/session';
import { renderRoutes } from '../testing/render';
import { editedClient, liveClient, patchView } from '../testing/table-fixtures';
import { screenPosition, TALL } from '../table/layout';
import { ArenaTable } from './ArenaTable';

afterEach(cleanup);

const watch = (client = createFakeClient('arena'), lang: 'en' | 'ja' = 'en') => {
  const onLeave = vi.fn();
  renderRoutes([{ path: '/arena', element: <ArenaTable client={client} decider={null} onLeave={onLeave} onOpenKeys={vi.fn()} /> }, { path: '/practice', element: <p>practice</p> }], '/arena', { lang });
  return { client, onLeave };
};

describe('A-02 spectator view', () => {
  it('every seat is a bot with its cards face up from view.arena; no empty seat, no action bar, no hole cards of mine', async () => {
    const { client } = watch();
    await screen.findByTestId('A-02.spectatorBar');
    const v = client.getSnapshot().view!;
    for (const b of v.arena!.bots) {
      const cards = screen.getByTestId(`T-01.seatCards${b.seat}`);
      expect([...cards.querySelectorAll('[role="img"]')].map((c) => c.getAttribute('aria-label'))).toHaveLength(2);
    }
    expect(screen.queryAllByTestId(/^T-01\.seatEmpty/)).toHaveLength(0);
    expect(screen.queryByTestId('T-01.actionBar')).toBeNull();
    expect(screen.queryByTestId('T-01.holeCards')).toBeNull();
    expect(screen.getByTestId('A-02.badge').textContent).toBe('Bots only · every card visible');
  });

  it('cards come from view.arena ONLY: an arena entry without cards shows none even if the seat data had some', async () => {
    const client = editedClient('arena', (s) => ({ ...s, view: { ...s.view!, arena: { bots: s.view!.arena!.bots.map((b) => (b.seat === 2 ? { ...b, holeCards: null } : b)) } } }));
    watch(client);
    await screen.findByTestId('A-02.spectatorBar');
    expect(screen.queryByTestId('T-01.seatCards2')).toBeNull();
    expect(screen.getByTestId('T-01.seatCards0')).toBeTruthy();
  });

  it('MiniOdds by each bot with a decision; the feed newest first with street, backup tag and compact chips', async () => {
    watch();
    await screen.findByTestId('A-02.spectatorBar');
    expect(screen.getByTestId('A-02.odds0').textContent).toContain('≈46.0%');
    expect(screen.getByTestId('A-02.odds0').textContent).toContain('estimate, usually within 3 points');
    const feed = screen.getByTestId('A-02.thoughtFeed');
    expect(feed.textContent).toContain('Live thoughts');
    const rows = [...feed.querySelectorAll('ol > li')];
    expect(rows.length).toBe(6);
    expect(rows.some((r) => r.textContent?.includes('Backup move') && r.textContent.includes('Seven-deuce'))).toBe(true);
    expect(rows[0]!.textContent).toContain('vs 2 random hands');
    expect(rows[0]!.querySelectorAll('li').length).toBe(2); // compact CalcChips: Win + vs
  });

  it('nothing of a room to join or a contest: no invite, code, "Take a seat", win rate, ranking or "Best model"', async () => {
    watch();
    await screen.findByTestId('A-02.spectatorBar');
    const text = document.body.textContent ?? '';
    for (const banned of ['Copy invite link', 'Invite', 'Take a seat', 'Win rate', 'Ranking', 'Best model', 'K7M2Q']) expect(text).not.toContain(banned);
  });

  it('E-PROJ-ARENA-DENIED: "The bots-only view isn\'t available…" + "Want to play?" -> /practice + home', async () => {
    const client = editedClient('arena', (s) => ({ ...s, conn: { ...s.conn, error: 'E-PROJ-ARENA-DENIED' } }));
    const h = watch(client);
    const card = await screen.findByTestId('A-02.denied');
    expect(card.textContent).toContain("The bots-only view isn't available in this room.");
    fireEvent.click(screen.getByTestId('A-02.home'));
    expect(h.onLeave).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('A-02.playYourself'));
    expect(await screen.findByText('practice')).toBeTruthy();
  });

  it('E-ENG-INVARIANT: the alert screen\'s arena variant — Resume and Stop watching', async () => {
    const client = editedClient('arena', (s) => ({ ...s, alert: { code: 'E-ENG-INVARIANT', atMs: 1 } }));
    const h = watch(client);
    await screen.findByTestId('T-01.alert');
    fireEvent.click(screen.getByTestId('T-01.alertResume'));
    expect(client.calls.map((c) => c.method).filter((m) => m !== 'subscribe')).toEqual(['resume']);
    expect(screen.getByTestId('T-01.alertLeave').textContent).toBe('Stop watching');
    fireEvent.click(screen.getByTestId('T-01.alertLeave'));
    expect(h.onLeave).toHaveBeenCalledTimes(1);
  });

  it('the win chance is the last line of the name plate, read out, and the taller seats grow up, the bottom one down', async () => {
    const { client } = watch();
    await screen.findByTestId('A-02.spectatorBar');
    const line = screen.getByTestId('A-02.odds0');
    expect(line.closest('[aria-hidden="true"]')).toBeNull();
    expect(line.parentElement!.contains(screen.getByTestId('T-01.seatName0'))).toBe(true);
    const view = client.getSnapshot().view!;
    for (const s of view.seats) {
      const bottom = screenPosition(s.seat, view.me.seat, view.seats.length) === 0;
      expect(screen.getByTestId(`T-01.place${s.seat}`).className).toContain(` ${bottom ? 'md:mt' : 'md:-mt'}-${TALL.aFoot / 2 / 4}`);
    }
    // ... and the table has the room for it.
    expect(screen.getByTestId('T-01.scroll').className).toContain(`pt-${TALL.bTop / 4}`);
  });

  it('a seat the arena refilled shows "Refilled" for 2 s', () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const client = liveClient('arena');
      watch(client);
      const v = client.getSnapshot().view!;
      const broke = v.seats.map((s) => (s.seat === 3 ? { ...s, occupant: { ...s.occupant!, stack: 0 } } : s));
      act(() => client.push((s) => ({ ...s, view: patchView(v, { seats: broke }) })));
      act(() => client.push((s) => ({ ...s, view: patchView(v, { seats: v.seats }) })));
      expect(screen.getByTestId('A-02.refilled3').textContent).toBe('Refilled');
      act(() => vi.advanceTimersByTime(2000));
      expect(screen.queryByTestId('A-02.refilled3')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('an all-in that won chips back is not "Refilled"; the one that lost them all is', () => {
    const client = liveClient('arena');
    watch(client);
    const v = client.getSnapshot().view!;
    const stacks = (of: Record<number, number>) => v.seats.map((s) => (s.seat in of ? { ...s, occupant: { ...s.occupant!, stack: of[s.seat]! } } : s));
    act(() => client.push((s) => ({ ...s, view: patchView(v, { seats: stacks({ 1: 0, 3: 0 }) }) })));
    const result = { handId: 'h', pots: [], returned: [], showdown: [], endStacks: [{ seat: 1, stack: 20_000 }, { seat: 3, stack: 0 }], botReveals: [] };
    act(() => client.push((s) => ({ ...s, view: patchView(v, { seats: stacks({ 1: 20_000, 3: 10_000 }), result }) })));
    expect(screen.queryByTestId('A-02.refilled1')).toBeNull();
    expect(screen.getByTestId('A-02.refilled3').textContent).toBe('Refilled');
  });

  it('hand end: the feed gets "Hand #n — {winner} wins {n}"', () => {
    const client = liveClient('arena');
    watch(client);
    const v = client.getSnapshot().view!;
    act(() =>
      client.push((s) => ({
        ...s,
        view: patchView(v, { room: { phase: 'BETWEEN_HANDS' }, result: { handId: v.hand!.handId, pots: [{ kind: 'main', amount: 1600, eligible: [0, 2, 3], winners: [3], shares: [1600] }], returned: [], showdown: [], endStacks: [], botReveals: [] } }),
      })),
    );
    expect(within(screen.getByTestId('A-02.thoughtFeed')).getByText(`Hand #${v.hand!.no} — Rex wins 1,600`)).toBeTruthy();
  });

  // Review m-3 M20: arena cards are face up all hand long (view.arena), so the hand-end M-REVEAL flip never plays on
  // them — even when the result carries bot reveals.
  it('hand end with bot reveals: arena seats keep their cards still — no M-REVEAL flip', () => {
    const client = liveClient('arena');
    watch(client);
    const v = client.getSnapshot().view!;
    const reveals = createFakeClient('bot-reveal').getSnapshot().view!.result!.botReveals.map((r, i) => ({ ...r, seat: v.arena!.bots[i]!.seat }));
    act(() =>
      client.push((s) => ({
        ...s,
        view: patchView(v, { room: { phase: 'BETWEEN_HANDS' }, result: { handId: v.hand!.handId, pots: [], returned: [], showdown: [], endStacks: [], botReveals: reveals } }),
      })),
    );
    for (const r of reveals) expect(screen.getByTestId(`T-01.seatCards${r.seat}`).querySelectorAll('[role="img"]')).toHaveLength(2);
    expect(document.querySelectorAll('[data-motion="flip"]')).toHaveLength(0);
  });

  it('ja HUD chip and feed title', async () => {
    watch(createFakeClient('arena'), 'ja');
    await screen.findByTestId('A-02.spectatorBar');
    expect(screen.getByTestId('A-02.badge').textContent).toBe('ボットのみ・全員の手札を表示');
    expect(screen.getByTestId('A-02.thoughtFeed').textContent).toContain('リアルタイムの本音');
  });
});

// Lead R2-L2 (Thomas 3-1 m-1, contract p6): at COMPLETE the arena field is emptied and the hand's decisions travel in
// result.botReveals only (same handId:seat:actionIndex key). The decision that ends the hand is only in that view.
// Lead R2-L19 (re-review O-5): the feed's list survives the 1024 move between the side panel and the felt column.
describe('A-02 feed across the hand end and the 1024 breakpoint', () => {
  let wide = true;
  const changes = new Set<() => void>();
  const original = window.matchMedia;
  beforeEach(() => {
    wide = true;
    changes.clear();
    window.matchMedia = ((q: string) => ({
      get matches() {
        return q.includes('1024') ? wide : !q.includes('orientation');
      },
      media: q,
      addEventListener: (_: string, cb: () => void) => changes.add(cb),
      removeEventListener: (_: string, cb: () => void) => changes.delete(cb),
    })) as unknown as typeof window.matchMedia;
  });
  afterEach(() => {
    window.matchMedia = original;
  });
  const setWide = (next: boolean) => {
    wide = next;
    for (const cb of [...changes]) cb();
  };
  const rows = () => [...screen.getByTestId('A-02.thoughtFeed').querySelectorAll('ol > li')].map((li) => li.textContent ?? '');
  const FINAL = 'Turn card paired the board. Calling it down.';

  /** The COMPLETE view as the engine sends it after R2-L2: no arena thoughts, the hand's decisions in botReveals. */
  function handEnd(v: PlayerView): PlayerView {
    const reveals: BotReveal[] = v.arena!.bots.map((b) => {
      const occ = v.seats.find((x) => x.seat === b.seat)!.occupant!;
      const decisions = b.thoughts.map((th) => ({ actionIndex: th.actionIndex, street: th.street, action: 'call' as const, amount: 0, thought: th.text, metrics: th.metrics, fallback: th.fallback, fallbackCode: null }));
      if (b.seat === 3) decisions.push({ actionIndex: 8, street: 'TURN', action: 'call', amount: 400, thought: FINAL, metrics: null, fallback: false, fallbackCode: null });
      return { seat: b.seat, name: occ.name, engine: occ.bot!.engine, provider: occ.bot!.provider, model: occ.bot!.model, style: occ.bot!.style, holeCards: b.holeCards!, decisions, chat: [] };
    });
    return patchView(
      { ...v, arena: { bots: v.arena!.bots.map((b) => ({ ...b, thoughts: [] })) } },
      { room: { phase: 'BETWEEN_HANDS' }, result: { handId: v.hand!.handId, pots: [{ kind: 'main', amount: 1600, eligible: [0, 2, 3], winners: [3], shares: [1600] }], returned: [], showdown: [], endStacks: [], botReveals: reveals } },
    );
  }

  it('the hand-ending decision comes from result.botReveals, once; nothing seen during the hand repeats (failed: missing)', () => {
    const client = liveClient('arena');
    watch(client);
    const v = client.getSnapshot().view!;
    expect(rows()).toHaveLength(6);
    act(() => client.push((s) => ({ ...s, view: handEnd(v) })));
    const after = rows();
    expect(after).toHaveLength(8); // 6 + the hand-ending decision + the divider
    expect(after[0]).toBe(`Hand #${v.hand!.no} — Rex wins 1,600`);
    expect(after[1]).toContain(FINAL);
    expect(after[1]).toContain('Rex');
    expect(after.filter((r) => r.includes(FINAL))).toHaveLength(1);
    expect(after.filter((r) => r.includes('Seven-deuce'))).toHaveLength(1);
    // MiniOdds keep the bot's last decision with numbers through the hand end (seat 0's preflop 46 %).
    expect(screen.getByTestId('A-02.odds0').textContent).toContain('≈46.0%');
  });

  it('crossing 1024 (side panel -> under the felt) keeps the earlier hands (failed: only the current view\'s)', () => {
    const client = liveClient('arena');
    watch(client);
    const v = client.getSnapshot().view!;
    expect(within(screen.getByTestId('T-01.side')).getByTestId('A-02.thoughtFeed')).toBeTruthy();
    act(() => client.push((s) => ({ ...s, view: handEnd(v) })));
    const next = patchView(
      { ...v, arena: { bots: v.arena!.bots.map((b) => ({ ...b, thoughts: b.seat === 0 ? [{ actionIndex: 1, street: 'PREFLOP' as const, text: 'New hand, folding junk.', fallback: false, metrics: null }] : [] })) } },
      { room: { phase: 'IN_HAND' }, hand: { ...v.hand!, handId: 'arena-next', no: v.hand!.no + 1 }, result: null },
    );
    act(() => client.push((s) => ({ ...s, view: next })));
    expect(rows()).toHaveLength(9);
    act(() => setWide(false));
    expect(screen.queryByTestId('T-01.side')).toBeNull();
    const narrow = rows();
    expect(narrow).toHaveLength(9);
    expect(narrow[0]).toContain('New hand, folding junk.');
    expect(narrow.some((r) => r.includes(`Hand #${v.hand!.no} — Rex wins 1,600`))).toBe(true);
    expect(narrow.some((r) => r.includes(FINAL))).toBe(true);
  });
});

// 4-3 AC-17 ④ (Thomas 3-3 re-review 3 m-14): one arena view carrying several bots' decisions lists them oldest first by
// actionIndex ACROSS seats, so the newest-first feed stays in time order. Kills mutant A3 (the sort removed).
describe('handThoughts order across seats (m-14)', () => {
  it('seat 0 at actionIndex 5 and seat 1 at 2 come out as 1:2 then 0:5', async () => {
    const { handThoughts } = await import('./thoughts');
    const v = createFakeClient('arena').getSnapshot().view!;
    const bots = v.arena!.bots.map((b, i) => ({
      ...b,
      thoughts: i === 0 ? [{ actionIndex: 5, street: 'FLOP' as const, text: 'late', fallback: false, metrics: null }] : i === 1 ? [{ actionIndex: 2, street: 'PREFLOP' as const, text: 'early', fallback: false, metrics: null }] : [],
    }));
    const out = handThoughts({ ...v, arena: { ...v.arena!, bots } });
    expect(out.map((t) => `${t.seat}:${t.actionIndex}`)).toEqual([`${bots[1]!.seat}:2`, `${bots[0]!.seat}:5`]);
  });
});
