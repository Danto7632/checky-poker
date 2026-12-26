// A-PROJ-VERIFY: line of defence 2 (ADR-0002). Run on EVERY outgoing view, release builds included.
//
// It recomputes, independently of project.ts, the set of cards this viewer may see, then walks ONLY the
// card-typed fields of the view (plus two shape checks for where bot thoughts may travel). A card outside the set
// throws E-PROJ-LEAK-BLOCKED and the caller drops the message. It deliberately does not search strings: a nickname
// 'Kd' or a random handId must never stop a game.
// The visibility rules are written out again here on purpose — a bug shared with projectView would otherwise
// pass both lines of defence.
import { cardString } from '../cards/card';
import type { TableState, Viewer } from '../table/state';
import { CheckyError } from '../util/checky-error';
import type { PlayerView } from './brand';

function allowedCards(t: TableState, viewer: Viewer): Set<string> {
  const allowed = new Set<string>();
  const hand = t.hand;
  if (hand === null) return allowed;
  const add = (cards: readonly number[]): void => {
    for (const c of cards) allowed.add(cardString(c));
  };
  // A dealt board is public; it stays public after a void (close now, E-ENG-INVARIANT) — R0 M3. Hole cards of a
  // voided hand are never shown to anyone, own ones included.
  add(hand.board);
  if (hand.street === 'VOIDED') return allowed;
  const meSeat = viewer.kind === 'seat' || viewer.kind === 'bot' ? viewer.seat : null;
  // ux37 rule 4, read again from the settings: only a person watching a friend room, never a seat or a bot.
  const watch = viewer.kind === 'watcher' && t.config.kind === 'friend' ? (t.config.settings.spectatorCards ?? 'hidden') : 'hidden';
  const watcherSees = watch === 'live' || (watch === 'after' && hand.street === 'COMPLETE');
  for (const p of hand.seats) {
    // Who held these cards is a fact of the deal, not of the seat now: a bot removed from this hand stays revealable
    // after its seat is emptied (US29 AC2), and whoever takes a seat between hands never owns the cards dealt there.
    const isBot = t.handBots.includes(p.seat);
    // Own cards by identity, not by the seat object's `dealt` flag that projection reads (SEC-R2C-01): a person only
    // if the rpk dealt this seat is the rpk sitting there now; a bot viewer only for a seat dealt to a bot.
    const owner = t.handOwners[p.seat] ?? null;
    const own = p.seat === meSeat && (viewer.kind === 'bot' ? isBot : owner !== null && t.seats[p.seat]?.rpk === owner);
    // R12: from SHOWDOWN on every live seat shows; at COMPLETE exactly the seats listed in the showdown.
    const shownAtShowdown =
      !p.folded &&
      (hand.street === 'SHOWDOWN' || (hand.street === 'COMPLETE' && (hand.result?.showdown.some((x) => x.seat === p.seat) ?? false)));
    const botAfterHand = hand.street === 'COMPLETE' && isBot;
    const arenaBot = viewer.kind === 'arena' && isBot;
    // SHOW (ux37 rule 6): only at COMPLETE, never to a bot viewer.
    const shownByOwner = hand.street === 'COMPLETE' && viewer.kind !== 'bot' && t.shown.includes(p.seat);
    if (own || shownAtShowdown || botAfterHand || arenaBot || watcherSees || shownByOwner) add(p.hole);
  }
  return allowed;
}

export function verifyView(view: PlayerView, t: TableState, viewer: Viewer): void {
  // D16 (Michael R2 SEC-R2-06): bot thoughts are strings, which this walk never reads, so their two carriers are
  // checked by shape instead — ArenaView only for the arena spectator, bot reveals only once the hand is COMPLETE.
  if (view.arena !== null && viewer.kind !== 'arena') throw new CheckyError('E-PROJ-LEAK-BLOCKED');
  if ((view.result?.botReveals.length ?? 0) > 0 && t.hand?.street !== 'COMPLETE') throw new CheckyError('E-PROJ-LEAK-BLOCKED');
  const allowed = allowedCards(t, viewer);
  const check = (cards: readonly string[] | null | undefined): void => {
    if (cards === null || cards === undefined) return;
    for (const c of cards) if (!allowed.has(c)) throw new CheckyError('E-PROJ-LEAK-BLOCKED');
  };
  check(view.me.holeCards);
  for (const s of view.seats) check(s.occupant?.inHand?.cards);
  check(view.hand?.board);
  for (const x of view.result?.showdown ?? []) {
    check(x.cards);
    check(x.best5);
  }
  for (const r of view.result?.botReveals ?? []) check(r.holeCards);
  for (const b of view.arena?.bots ?? []) check(b.holeCards);
}
