// Test fixtures for story 4-3 (history, review, share, your data). Tests only — app code never imports this file.
//   records   REAL hand records made by the engine's own path (table reducer -> projection -> RecordBuilder): the
//             test file passes the engine test helpers in (recordSet — lint lets only *.test files import them by
//             path): practice showdowns, side pots, LLM bot thoughts + chat, arena hands. Nothing is hand-written, so
//             every record replays (verifyReplay) exactly like a stored one.
//   storage   the REAL @/storage on a fresh fake-indexeddb factory and fresh Web Storages per test.
//   render    the app providers around routes with that storage (renderRoutes' twin for a real StorageApi).
// The fake's globals (IDBKeyRange, IDBRequest…) must exist, or storage cannot open IndexedDB and quietly runs on its
// memory twin (E-STO-UNAVAILABLE) — realStorage() checks that it did not.
import 'fake-indexeddb/auto';
import type { ReactNode } from 'react';
import { IDBFactory } from 'fake-indexeddb';
import { render, type RenderResult } from '@testing-library/react';
import { createMemoryRouter, RouterProvider, type RouteObject } from 'react-router';
import type { Lang } from '@checky/engine/protocol';
import { verifyReplay, type HandRecordV1 } from '@checky/engine/record';
import { createStorage, type StorageApi } from '@/storage';
import { createAppServices, type AppServices } from '../composition';
import { NOTICE_VERSION } from '../gate/notice';
import { TableSessionProvider } from '../room/TableSessionProvider';
import { ServicesProvider } from '../shell/ServicesProvider';
import { TooltipProvider } from '../ui/Tooltip';
import { PROFILE } from './render';

type Source = { rec: HandRecordV1; source?: string }[];

// The engine's RecordBuilder leaves playedAt '' — session's record sink stamps the device time right before
// hands.put (S11-F09); these records get a fixed one the same way.
const STAMP = '2026-12-18T06:00:00.000Z';
const stamped = (r: HandRecordV1): HandRecordV1 => ({ ...structuredClone(r), playedAt: r.playedAt === '' ? STAMP : r.playedAt });

const pick = (list: Source, ok: (r: HandRecordV1) => boolean, what: string): HandRecordV1 => {
  const found = list.find((x) => ok(x.rec) && verifyReplay(x.rec).ok)?.rec;
  if (found === undefined) throw new Error(`review-fixtures: no ${what} record`);
  return stamped(found);
};

const mine = (r: HandRecordV1) => r.actions.filter((a) => a.seat === r.me.seat && a.type !== 'post_sb' && a.type !== 'post_bb').length;

export interface RecordSet {
  /** A showdown with a main pot and side pots, my seat in it. */
  sidePot(): HandRecordV1;
  /** Bot reveals with thoughts and bot chat, my decisions in it (LLM bots of the regression set). */
  botTalk(): HandRecordV1;
  /** An arena hand: no recording seat (me.seat null), every bot revealed. */
  arena(): HandRecordV1;
  /** The n-th practice record with my decisions. */
  practice(n?: number): HandRecordV1;
  /** Real records of every source, re-identified as distinct hands 1.. at t0 + k * step (newest last). */
  many(count: number, t0: number, stepMs?: number): HandRecordV1[];
}

/** `practice` = practiceRecords(…), `regression` = regressionRecords(…) from packages/engine/test/helpers (lazy, once). */
export function recordSet(practice: () => Source, regression: () => Source): RecordSet {
  let p: Source | null = null;
  let r: Source | null = null;
  const P = () => (p ??= practice());
  const R = () => (r ??= regression());
  return {
    sidePot: () => pick(R(), (x) => x.pots.length >= 2 && x.me.seat !== null && mine(x) > 0, 'side-pot'),
    botTalk: () => pick(R(), (x) => x.botChat.length > 0 && x.me.seat !== null && mine(x) > 0 && x.botReveals.some((b) => b.decisions.some((d) => d.thought !== '')), 'bot chat'),
    arena: () => pick(R(), (x) => x.mode === 'arena' && x.me.seat === null, 'arena'),
    practice: (n = 0) => stamped(P().filter((x) => mine(x.rec) > 0)[n]!.rec),
    many(count, t0, stepMs = 60_000) {
      const base = R()
        .filter((x) => x.source !== 'spectator')
        .map((x) => x.rec);
      return Array.from({ length: count }, (_, k) => {
        const rec = structuredClone(base[k % base.length]!);
        const id = `hand${String(k + 1).padStart(4, '0')}-${rec.id.slice(0, 8)}`;
        return { ...rec, id, handId: id, no: rec.no === null ? null : k + 1, playedAt: new Date(t0 + k * stepMs).toISOString() };
      });
    },
  };
}

/**
 * The shape the share decoder gives a received hand (D-43-7: id = handId = 'shared:' + 22, no null, no coaching) —
 * for list filters only, not for replay checks. hands.put checks it like an import does (lead R3-L1).
 */
export function asShared(r: HandRecordV1, importedAt: string): HandRecordV1 {
  const id = `shared:${r.id.slice(0, 22).padEnd(22, 'x')}`;
  return { ...r, id, handId: id, mode: 'shared', no: null, coaching: null, playedAt: importedAt, shared: { importedAt, anonymized: true } };
}

export interface RealStorage {
  storage: StorageApi;
  local: Storage;
  session: Storage;
  idb: IDBFactory;
}

/** A Storage with the Web Storage API over a Map (happy-dom's own are shared across the file). */
export function memoryArea(): Storage {
  const m = new Map<string, string>();
  return {
    get length() {
      return m.size;
    },
    key: (i: number) => [...m.keys()][i] ?? null,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, String(v)),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
  };
}

/** The real storage module on a fresh fake IndexedDB, consented, with a profile. */
export async function realStorage(opts: { local?: Storage; session?: Storage; profile?: boolean } = {}): Promise<RealStorage> {
  const idb = new IDBFactory();
  const local = opts.local ?? memoryArea();
  const session = opts.session ?? memoryArea();
  const storage = createStorage({ indexedDB: idb, localStorage: local, sessionStorage: session });
  storage.consent.accept(NOTICE_VERSION);
  if (opts.profile !== false) await storage.profile.save({ nickname: PROFILE.nickname, avatarSeed: PROFILE.avatarSeed, lang: 'en' });
  await storage.hands.count();
  if (storage.issue() !== null) throw new Error(`realStorage: storage is not on IndexedDB (${storage.issue()})`);
  return { storage, local, session, idb };
}

export interface StorageHarness extends RenderResult {
  services: AppServices;
  router: ReturnType<typeof createMemoryRouter>;
}

/** Routes at `path` inside every app provider, over the given (real) storage. */
export function renderWithStorage(routes: RouteObject[], path: string, storage: StorageApi, lang: Lang = 'en', extra: ReactNode = null): StorageHarness {
  if (lang !== 'en') storage.lang.set(lang);
  const services = createAppServices(storage);
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const result = render(
    <ServicesProvider services={services}>
      <TooltipProvider>
        <TableSessionProvider>
          <RouterProvider router={router} />
          {extra}
        </TableSessionProvider>
      </TooltipProvider>
    </ServicesProvider>,
  );
  return { ...result, services, router };
}

/** Network entry points a screen must not touch (SC10 / AC-1 "requests 0"). Returns the call counters. */
export function networkSpies(vi: typeof import('vitest').vi): { calls: () => number; restore: () => void } {
  const g = globalThis as Record<string, unknown>;
  const names = ['fetch', 'WebSocket', 'RTCPeerConnection', 'EventSource', 'XMLHttpRequest'] as const;
  const saved = names.map((n) => [n, g[n]] as const);
  let count = 0;
  for (const n of names) g[n] = vi.fn(() => void (count += 1));
  const beacon = typeof navigator.sendBeacon === 'function' ? navigator.sendBeacon : undefined;
  Object.defineProperty(navigator, 'sendBeacon', { configurable: true, value: vi.fn(() => ((count += 1), true)) });
  return {
    calls: () => count,
    restore: () => {
      for (const [n, v] of saved) g[n] = v;
      Object.defineProperty(navigator, 'sendBeacon', { configurable: true, value: beacon });
    },
  };
}
