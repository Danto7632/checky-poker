// Table test helpers: views from Phillip's fake scenarios (A-SES-FAKE) and a recording TableActions context.
// Tests only.
import type { ReactElement } from 'react';
import { vi, type Mock } from 'vitest';
import type { PlayerView } from '@checky/engine/protocol';
import { createFakeClient, type ClientSnapshot, type FakeClient } from '@/session';
import { TableActionsContext, type TableActions } from '../table/TableActionsContext';
import { renderI18n } from './render';
import type { Lang } from '@checky/engine/protocol';

export function fakeView(scenario: string): PlayerView {
  const view = createFakeClient(scenario).getSnapshot().view;
  if (view === null) throw new Error(`scenario ${scenario} has no view`);
  return view;
}

/** Optional commands (only some tables have them: sitAt, standUp, bigScreen, dealNow…) — a test adds them itself. */
type OptionalKeys = { [K in keyof TableActions]-?: undefined extends TableActions[K] ? K : never }[keyof TableActions];
type Commands = Omit<TableActions, 'role' | 'host' | 'aiItem' | OptionalKeys>;
export type StubActions = { [K in keyof Commands]: Mock<Commands[K]> } & Pick<TableActions, 'role' | 'host' | 'aiItem' | OptionalKeys>;

export function stubActions(over: Partial<Pick<TableActions, 'role' | 'host' | 'aiItem'>> = {}): StubActions {
  return {
    role: over.role ?? 'practice',
    host: over.host ?? null,
    aiItem: over.aiItem ?? null,
    addAiBot: vi.fn<TableActions['addAiBot']>(),
    removeBot: vi.fn<TableActions['removeBot']>(),
    editBot: vi.fn<TableActions['editBot']>(),
    closeRoom: vi.fn<TableActions['closeRoom']>(),
    addHouseBot: vi.fn<TableActions['addHouseBot']>(),
    toggleMute: vi.fn<TableActions['toggleMute']>(),
    askKick: vi.fn<TableActions['askKick']>(),
    act: vi.fn<TableActions['act']>(() => Promise.resolve({ ok: true })),
    sit: vi.fn<TableActions['sit']>(),
    refill: vi.fn<TableActions['refill']>(),
    pause: vi.fn<TableActions['pause']>(),
    resume: vi.fn<TableActions['resume']>(),
    setOption: vi.fn<TableActions['setOption']>(),
    requestLeave: vi.fn<TableActions['requestLeave']>(),
  };
}

export function renderWithActions(ui: ReactElement, actions: StubActions = stubActions(), lang: Lang = 'en') {
  const wrap = (node: ReactElement) => <TableActionsContext.Provider value={actions}>{node}</TableActionsContext.Provider>;
  const result = renderI18n(wrap(ui), lang);
  return { actions, ...result, rerender: (node: ReactElement) => result.rerender(wrap(node)) };
}

/**
 * Sitting out with chips and no live cards — the real state after the third timeout folded my hand. The fake
 * `sitting-out` fixture keeps my cards, and while I hold live cards the bottom slot's first match is the Check/Fold
 * row (act > pre > next, components.md 3.1), not the sit-out card.
 */
export function sittingOutClient(): FakeClient {
  const base = createFakeClient('sitting-out');
  const snap = base.getSnapshot();
  const v = snap.view!;
  const seats = v.seats.map((x) => (x.occupant?.isMe ? { ...x, occupant: { ...x.occupant, inHand: null } } : x));
  // One stable snapshot object: useSyncExternalStore re-renders forever if getSnapshot returns a new one each call.
  const next = { ...snap, view: { ...v, seats } };
  return { ...base, getSnapshot: () => next };
}

/** A fake client whose snapshot a test can change: push() swaps the snapshot and notifies subscribers like session. */
export interface LiveClient extends FakeClient {
  push(next: ClientSnapshot | ((current: ClientSnapshot) => ClientSnapshot)): void;
}

export function liveClient(scenario: string | ClientSnapshot): LiveClient {
  const base = createFakeClient(typeof scenario === 'string' ? scenario : 'waiting');
  let snap = typeof scenario === 'string' ? base.getSnapshot() : scenario;
  const listeners = new Set<() => void>();
  return {
    ...base,
    getSnapshot: () => snap,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    push(next) {
      snap = typeof next === 'function' ? next(snap) : next;
      for (const l of [...listeners]) l();
    },
  };
}

/** The snapshot with its view replaced (the rest kept). */
export function withView(snap: ClientSnapshot, view: PlayerView): ClientSnapshot {
  return { ...snap, view };
}

/** A view with parts replaced (room and me merged, the rest swapped). */
export function patchView(view: PlayerView, over: { room?: Partial<PlayerView['room']>; me?: Partial<PlayerView['me']>; hand?: PlayerView['hand']; seats?: PlayerView['seats']; result?: PlayerView['result'] }): PlayerView {
  return {
    ...view,
    ...(over.hand !== undefined ? { hand: over.hand } : {}),
    ...(over.seats !== undefined ? { seats: over.seats } : {}),
    ...(over.result !== undefined ? { result: over.result } : {}),
    room: { ...view.room, ...over.room },
    me: { ...view.me, ...over.me },
  };
}

/** A fake client whose snapshot is `scenario` with the view changed by `edit` (stable reference). */
export function editedClient(scenario: string, edit: (snap: ClientSnapshot) => ClientSnapshot): FakeClient {
  const base = createFakeClient(scenario);
  const next = edit(base.getSnapshot());
  return { ...base, getSnapshot: () => next };
}
