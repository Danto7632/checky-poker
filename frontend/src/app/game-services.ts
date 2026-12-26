// Game services — loaded only after the gate (see composition.ts), first by the shell warm-up (practice/warmup.ts).
// This is the one app module that imports the session and ai indexes as values, so their whole graph (host Worker,
// metrics Worker, net, the BYOK adapters) stays out of the pre-gate bundle.
//
// Bot deciders (A-APP-COMPOSE, A-AI-BOT.lifetime, story 3-3): every room this tab hosts — practice, a friend room, the
// arena — gets a decider of its own from createRoomDecider(), passed in SessionDeps.botDecider, because usage and the
// call cap (DV10) are counted per room. The screen keeps the same decider for UsageMeter and CallCapNotice
// (decider.usage / subscribe / setCap). A guest needs none (the host decides). The release path only ever makes the
// real createLlmBotDecider(); the scripted createMockDecider() is reached only in a VITE_E2E build whose hook object
// carries `llm` (D-33-8): the build-time constant removes that branch, and with it the mock, from release bundles.
// Friend room (I-12, story 2-3): the host and guest factories and the net helpers session re-exports (app never
// imports net). Using them here makes session's lazy net runtime (Trystero) reachable from this chunk — it loads only
// when a room is opened or joined, never for practice (scan-allow practice_flow.outside).
import type { DecisionMetrics, MetricsView } from '@checky/analysis';
import type { BotSpec, RoomSettings } from '@checky/engine/protocol';
import { defaults, getE2EHooks } from '@/config';
import { computeMetricsAsync, createLlmBotDecider, createMockDecider, keys, looksLikeApiKey, models, prewarmMetrics, testConnection } from '@/ai';
import {
  clearActiveGuestRoom,
  createArenaClient,
  createGuestClient,
  createHostClient,
  createPracticeClient,
  diagnose,
  formatRoomCode,
  getActiveGuestRoom,
  getDevTap,
  parseRoomCode,
  prewarmPracticeHost,
} from '@/session';
import type { ArenaTableClient, BotDecider, DevTap, Diagnosis, HostTableClient, PracticeTableClient, SessionDeps, TableClient } from '@/session';
import type { LocalProfile } from '@/storage';
import type { AppServices } from './composition';

export interface PracticeRequest {
  settings: RoomSettings;
  bots: BotSpec[];
  /** Snapshot taken by the caller at creation time: a nickname change applies from the next client (US2 AC3). */
  profile: LocalProfile;
  /** This room's decider (createRoomDecider), used for its llm bots. */
  decider?: BotDecider | undefined;
}

/** The BYOK surface the key screen, the add-bot sheet and the AI entry points use (api.ai.v1 A-AI-KEYS/TEST/MODELS). */
export interface AiApi {
  keys: typeof keys;
  testConnection: typeof testConnection;
  models: typeof models;
  /** R3-L5: the add-bot sheet refuses a key pasted where a model id goes (the one rule, Stephen's — no app regex). */
  looksLikeApiKey: typeof looksLikeApiKey;
}

export interface GameServices {
  /** Throws an error with a `code` when the table cannot be created (shown as the practice crash screen). */
  createPractice(req: PracticeRequest): PracticeTableClient;
  computeMetrics(view: MetricsView): Promise<DecisionMetrics>;
  /**
   * Spawns the tab's dealer Worker and metrics Worker now, while their scripts can still be fetched (the shell
   * warm-up once per tab, R0-L12 / R0-L29), and reused by every later table. Resolves true once BOTH have answered —
   * their scripts were fetched and run (lead review 4 R0-L36) — and false if either could not be made or crashed
   * first. Never rejects; idempotent while the same Workers live (prewarmPracticeHost / prewarmMetrics).
   */
  prewarm(): Promise<boolean>;
  /** A-SES-HOST. Rejects CheckyError E-ENG-INVALID-INIT for settings the friend room refuses (never sent by R-01). */
  createHost(settings: RoomSettings, profile: LocalProfile, decider?: BotDecider, opts?: { watch?: boolean }): Promise<HostTableClient>;
  /** A-SES-ARENA (I-18). Throws CheckyError E-ENG-INVALID-INIT for 0/1/7+ bots or a bad spec. */
  createArena(settings: RoomSettings, bots: BotSpec[], decider: BotDecider): ArenaTableClient;
  /** A new decider for one room (see the header): mock only in an E2E build with hooks.llm, else the real one. */
  createRoomDecider(): BotDecider;
  ai: AiApi;
  /** A-SES-GUEST. Throws CheckyError E-JOIN-CODE-FORMAT synchronously for a malformed code (no connection made). */
  createGuest(code: string, profile: LocalProfile): TableClient;
  /** The room this tab was seated in (same-tab reload, cp.session.v1 — read only through session). */
  activeGuestRoom(): { code: string } | null;
  /** Forgets that room (cp.session.v1) — another tab deleted everything (R3-L8, WipeListener). */
  clearActiveGuestRoom(): void;
  /** routes.v1 room_code: upper-case, spaces and hyphens removed; throws E-JOIN-CODE-FORMAT unless 10 valid letters. */
  parseRoomCode(input: string): string;
  /** 'XXXXX-XXXXX'. */
  formatRoomCode(code: string): string;
  /** Relays open, NAT hint, online — no IP (loads the net runtime on first use). */
  diagnose(): Promise<Diagnosis>;
  /** Dev server / E2E builds only; null in release builds. */
  devTap(client: TableClient): DevTap | null;
}

export function sessionDeps(services: AppServices, botDecider?: BotDecider): SessionDeps {
  const deps: SessionDeps = { hands: services.storage.hands, device: services.storage.device, config: services.config };
  return botDecider === undefined ? deps : { ...deps, botDecider };
}

function createRoomDecider(): BotDecider {
  // A literal env read (not flags.E2E), so Vite folds it to false in release builds and the mock is tree-shaken away.
  if (import.meta.env.VITE_E2E === 'true') {
    const llm = getE2EHooks()?.llm;
    if (llm) return createMockDecider(llm);
  }
  return createLlmBotDecider({ cap: defaults.DV10 });
}

export function createGameServices(services: AppServices): GameServices {
  return {
    createPractice(req) {
      return createPracticeClient({ settings: req.settings, bots: req.bots, profile: req.profile, deps: sessionDeps(services, req.decider) });
    },
    computeMetrics: (view) => computeMetricsAsync(view, 'display'),
    // Both are called before either is awaited, so the two Worker scripts are fetched in parallel.
    prewarm: () => Promise.all([prewarmPracticeHost(), prewarmMetrics()]).then(([host, metrics]) => host && metrics),
    createHost: (settings, profile, decider, opts) => createHostClient({ settings, profile, deps: sessionDeps(services, decider), ...(opts?.watch ? { watch: true } : {}) }),
    createArena: (settings, bots, decider) => createArenaClient({ settings, bots, deps: sessionDeps(services, decider) }),
    createRoomDecider,
    ai: { keys, testConnection, models, looksLikeApiKey },
    createGuest: (code, profile) => createGuestClient({ code, profile, deps: sessionDeps(services) }),
    activeGuestRoom: getActiveGuestRoom,
    clearActiveGuestRoom,
    parseRoomCode,
    formatRoomCode,
    diagnose,
    devTap: getDevTap,
  };
}
