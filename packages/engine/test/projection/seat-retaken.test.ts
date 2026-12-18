// R2 fix (found while fixing Thomas M-1; same root cause): a finished hand stays on screen between hands, and its seat
// data was paired with whoever sits in that seat NOW. A guest who folded and left between hands had their unshown
// cards shown on a bot added to that seat, or handed as me.holeCards to the next guest seated there — and verifyView,
// reading the same current occupant, let both through. The hand now remembers who it was dealt to (TableSeat.dealt,
// TableState.handBots): projection shows the newcomer nothing of that hand and verifyView blocks it if it ever did.
import { describe, expect, it } from 'vitest';
import { cardString } from '../../src/cards/card';
import type { PlayerView } from '../../src/projection/brand';
import { projectView } from '../../src/projection/project';
import { verifyView } from '../../src/projection/verify';
import { createRecordBuilder } from '../../src/record/builder';
import type { Card } from '../../src/protocol/view-types';
import type { TableState, Viewer } from '../../src/table/state';
import { Friend } from '../helpers/friend';
import { llmBot, ruleBot } from '../helpers/table';

/** Host (seat 0), guest c1 (seat 1), rule bot (seat 2). c1 folds at its first turn; the hand is played to its end. */
function foldedGuestHand(): { f: Friend; hole: [Card, Card] } {
  const f = new Friend({ seatCount: 4 }, 'seat-retaken');
  f.hello('c1');
  f.cmd({ t: 'ADD_BOT', seat: null, bot: ruleBot('Rex') });
  f.cmd({ t: 'START' });
  f.playUntil((t) => t.hand?.toAct === 1);
  const hole = f.table.hand!.seats.find((p) => p.seat === 1)!.hole.map(cardString) as [Card, Card];
  f.guestAct('c1', 'fold');
  f.playUntil((t) => t.phase !== 'IN_HAND');
  expect(f.table.phase).toBe('BETWEEN_HANDS');
  expect(f.table.hand!.result!.showdown.some((x) => x.seat === 1)).toBe(false); // never shown
  return { f, hole };
}

/** The view with `cards` put back where the old code put them: on seat 1's occupant and as me.holeCards. */
function tainted(view: PlayerView, cards: [Card, Card]): PlayerView {
  const inHand = { bet: 0, committed: 0, folded: true, allIn: false, position: '', cards, lastActionIndex: null };
  return {
    ...view,
    me: view.me.seat === 1 ? { ...view.me, holeCards: cards } : view.me,
    seats: view.seats.map((s) => (s.seat === 1 && s.occupant !== null ? { ...s, occupant: { ...s.occupant, inHand } } : s)),
  } as PlayerView;
}

const VIEWERS: Viewer[] = [{ kind: 'seat', seat: 0 }, { kind: 'seat', seat: 1 }];

function expectNothingOfTheLeaver(f: Friend, hole: [Card, Card]): void {
  for (const viewer of VIEWERS) {
    const view = projectView(f.table, viewer);
    verifyView(view, f.table, viewer); // the real view passes
    expect(view.seats[1]!.occupant!.inHand).toBeNull(); // the newcomer was not in that hand
    // Folded and never shown: neither card may appear anywhere in the view (exact quoted card tokens).
    expect(JSON.stringify(view)).not.toMatch(new RegExp(`"(${hole[0]}|${hole[1]})"`));
    // Line of defence 2 on its own: had projection shown those cards to the newcomer, nothing would leave.
    expect(() => verifyView(tainted(view, hole), f.table, viewer)).toThrowError(expect.objectContaining({ code: 'E-PROJ-LEAK-BLOCKED' }));
  }
}

describe('a seat retaken between hands gets nothing of the finished hand', () => {
  it('guest folds, leaves; a bot is added to that seat: no folded card on it, for any viewer', () => {
    const { f, hole } = foldedGuestHand();
    f.msg('c1', 'G.LEAVE', {});
    f.cmd({ t: 'ADD_BOT', seat: 1, bot: llmBot('Newbie') });
    expect(f.table.seats[1]).toMatchObject({ kind: 'bot', nick: 'Newbie' });
    expectNothingOfTheLeaver(f, hole);
  });

  it('guest folds, leaves; the next guest is seated there: no me.holeCards, no record as "me"', () => {
    const { f, hole } = foldedGuestHand();
    f.msg('c1', 'G.LEAVE', {});
    f.hello('c2');
    expect(f.seatOf('c2')).toBe(1);
    const view = projectView(f.table, { kind: 'seat', seat: 1 });
    expect(view.me).toMatchObject({ seat: 1, holeCards: null });
    expectNothingOfTheLeaver(f, hole);
    // The newcomer's device records the hand it was shown as a spectator would (D12: its own point of view).
    const rec = createRecordBuilder({ mode: 'friend', appVersion: 't' }).onView(view)!;
    expect(rec.me).toEqual({ seat: null, holeCards: null });
    expect(rec.seats.find((s) => s.seat === 1)).toMatchObject({ kind: 'human', name: '' });
    expect(rec.seats.some((s) => s.kind === 'me')).toBe(false);
  });

  it('a kicked guest\'s seat retaken: the same', () => {
    const { f, hole } = foldedGuestHand();
    f.cmd({ t: 'KICK', seat: 1 });
    f.cmd({ t: 'ADD_BOT', seat: 1, bot: ruleBot('Ada') });
    expectNothingOfTheLeaver(f, hole);
  });

  it('control: the same guest reconnecting between hands keeps its seat and still sees its own cards', () => {
    const { f, hole } = foldedGuestHand();
    f.gone('c1');
    f.hello('c1b', { rpk: 'rpk-c1' });
    expect(f.seatOf('c1b')).toBe(1);
    const view = projectView(f.table, { kind: 'seat', seat: 1 });
    verifyView(view, f.table, { kind: 'seat', seat: 1 });
    expect(view.me.holeCards).toEqual(hole);
    expect(view.seats[1]!.occupant!.inHand).toMatchObject({ folded: true });
    expect(createRecordBuilder({ mode: 'friend', appVersion: 't' }).onView(view)!.me).toEqual({ seat: 1, holeCards: hole });
  });

  it('the bot seat of the finished hand retaken by a guest: that bot\'s reveal stays, the guest owns none of it', () => {
    const f = new Friend({ seatCount: 4 }, 'bot-seat-retaken');
    f.cmd({ t: 'ADD_BOT', seat: null, bot: ruleBot('Rex') }); // seat 1
    f.cmd({ t: 'START' });
    f.playUntil((t) => t.phase !== 'IN_HAND');
    const botHole = f.table.hand!.seats.find((p) => p.seat === 1)!.hole.map(cardString);
    f.cmd({ t: 'REMOVE_BOT', seat: 1 });
    f.hello('c1');
    expect(f.seatOf('c1')).toBe(1);
    const t: TableState = f.table;
    const view = projectView(t, { kind: 'seat', seat: 1 });
    verifyView(view, t, { kind: 'seat', seat: 1 });
    expect(view.me.holeCards).toBeNull();
    expect(view.result!.botReveals.find((r) => r.seat === 1)).toMatchObject({ name: 'Rex', holeCards: botHole });
    // A record keeps the bot that played the seat, not the guest who sits there now.
    const rec = createRecordBuilder({ mode: 'friend', appVersion: 't' }).onView(view)!;
    expect(rec.me.seat).toBeNull();
    expect(rec.seats.find((s) => s.seat === 1)).toMatchObject({ kind: 'bot', name: 'Rex', bot: { engine: 'rule', label: 'Rex', style: 'balanced' } });
  });
});
