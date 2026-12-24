// Pure readings of a HandRecordV1 and its replay frames for V-02 (history review) and SH-02 (shared replay). The
// screens never compute poker results: frames come from the engine (replayFrames), numbers from the metrics Worker
// (computeMetricsAtAsync), outcomes from the record. What lives here is navigation and display bookkeeping only.
//
//   decisions   the recording seat's actions minus its blinds — exactly what computeMetricsAtAsync / metricsAt accept
//               (ml.md R3: "a non-blind action of me.seat, auto folds and checks included"); none for arena or a
//               shared arena hand (me.seat null)
//   start frame my first decision, else the first logged action (story AC-2); the frame of action i shows the table
//               right after it, so the timeline row, the stage and the DecisionPanel title all name the same action
//   streets     prev / next street jump to the first frame of the street (deal frames carry the new street)
//   tempo       M-DEMO (motion-spec §4, w5-r3-design-pre §7.5): 900 ms per step, +1,200 ms when the step shows a bot
//               thought, +600 ms on a deal frame; 2× halves all of it
//   pot         design-pre §7.3: while the street is not COMPLETE, settled pots + bets in front (the live potTotal
//               display sum); the COMPLETE frame has no pot (its chips are already in endStacks)
import type { ActionLogEntry, HandRecordV1, ReplayFrame } from '@checky/engine/record';
import type { MotionView } from '../table/diff-views';

export const isBlind = (a: Pick<ActionLogEntry, 'type'>): boolean => a.type === 'post_sb' || a.type === 'post_bb';

/** The recording seat's decisions in log order (empty without a recording seat). */
export function myDecisions(record: Pick<HandRecordV1, 'me' | 'actions'>): ActionLogEntry[] {
  const seat = record.me.seat;
  return seat === null ? [] : record.actions.filter((a) => a.seat === seat && !isBlind(a));
}

/**
 * V-02's line when the record has no decision of the recording seat (w5-r4-design-pre §3.6): my own record says "You
 * didn't act", a hand shared to me with Hero at the table says "Hero didn't act", and a shared hand without a Hero (an
 * arena hand, me.seat null) says nothing — there is nobody to speak of. null too when there are decisions.
 */
export function noDecisionLine(record: Pick<HandRecordV1, 'me' | 'actions' | 'mode'>): 'review.noDecision' | 'replay.noDecision' | null {
  if (myDecisions(record).length > 0) return null;
  if (record.mode !== 'shared') return 'review.noDecision';
  return record.me.seat === null ? null : 'replay.noDecision';
}

/** Index of the frame that shows the table right after actions[i]; -1 when absent. */
export function frameOfAction(frames: readonly ReplayFrame[], actionIndex: number): number {
  return frames.findIndex((f) => f.action !== null && f.action.i === actionIndex);
}

/** Where a replay opens: the first decision of the recording seat, else the first action (frame 1). */
export function startFrame(record: Pick<HandRecordV1, 'me' | 'actions'>, frames: readonly ReplayFrame[]): number {
  const first = myDecisions(record)[0];
  const at = first === undefined ? -1 : frameOfAction(frames, first.i);
  return at >= 0 ? at : Math.min(1, frames.length - 1);
}

/** The first frame of the next street (or the last frame). */
export function nextStreetFrame(frames: readonly ReplayFrame[], i: number): number {
  const street = frames[i]?.street;
  for (let k = i + 1; k < frames.length; k += 1) if (frames[k]!.street !== street) return k;
  return frames.length - 1;
}

/** The first frame of this street, or of the previous street when already there. */
export function prevStreetFrame(frames: readonly ReplayFrame[], i: number): number {
  const startOf = (k: number): number => {
    let s = k;
    while (s > 0 && frames[s - 1]!.street === frames[k]!.street) s -= 1;
    return s;
  };
  if (i <= 0) return 0;
  const here = startOf(i);
  return here < i ? here : startOf(here - 1);
}

/** Autoplay wait before showing `next` (M-DEMO). */
export function stepDelay(next: ReplayFrame, speed: 1 | 2): number {
  const ms = 900 + (next.thought !== null ? 1200 : 0) + (next.action === null ? 600 : 0);
  return ms / speed;
}

/** How many of the record's actions the table on this frame has seen (a deal frame has no action of its own). */
function actionsShown(record: Pick<HandRecordV1, 'actions'>, frame: ReplayFrame): number {
  if (frame.action !== null) return frame.action.i + 1;
  if (frame.street === 'COMPLETE') return record.actions.length;
  if (frame.board.length === 0) return 0; // frame 0, before the blinds
  const cards: Partial<Record<ActionLogEntry['street'], number>> = { PREFLOP: 0, FLOP: 3, TURN: 4, RIVER: 5 };
  return record.actions.filter((a) => (cards[a.street] ?? 0) < frame.board.length).length;
}

/** What TableMotion compares: one step forward plays the live table's motion, any other move just shows the frame. */
export function motionView(record: HandRecordV1, frame: ReplayFrame): MotionView {
  return {
    me: { seat: record.me.seat },
    hand: { handId: record.handId, street: frame.street, board: frame.board, buttonSeat: record.table.buttonSeat, pots: frame.pots, actions: record.actions.slice(0, actionsShown(record, frame)) },
    seats: record.seats.map((s) => ({ seat: s.seat, occupant: { name: s.name, kind: s.kind, inHand: { bet: frame.seats.find((x) => x.seat === s.seat)?.bet ?? 0 } } })),
    result: frame.street === 'COMPLETE' ? { pots: record.pots } : null,
  };
}

/** The pot FeltCentre shows on a frame, or null on the COMPLETE frame (design-pre §7.3). */
export function framePot(frame: ReplayFrame): { total: number; pots: ReplayFrame['pots'] } | null {
  if (frame.street === 'COMPLETE') return null;
  const total = frame.pots.reduce((sum, p) => sum + p.amount, 0) + frame.seats.reduce((sum, s) => sum + s.bet, 0);
  return { total, pots: frame.pots };
}

/** The recording seat's decision this frame shows, if the frame's action is one. */
export function decisionAt(record: Pick<HandRecordV1, 'me'>, frame: ReplayFrame | undefined): ActionLogEntry | null {
  const a = frame?.action ?? null;
  return a !== null && record.me.seat !== null && a.seat === record.me.seat && !isBlind(a) ? a : null;
}
