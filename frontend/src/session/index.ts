// session — the only game API the UI subscribes to (api.session.v1). app imports this index only.
export type {
  Ack,
  AppConfig,
  ArenaOptions,
  ArenaTableClient,
  ClientNotice,
  ClientSnapshot,
  GuestOptions,
  HostOptions,
  HostTableClient,
  InviteInfo,
  PracticeOptions,
  PracticeTableClient,
  SessionDeps,
  TableClient,
} from './types';
export type { BotDecider, BotDecision, BotInput } from '@/host';
export { createPracticeClient } from './practice';
// I-18 (story 3-1): the LLM arena — bots only, watched on this device (no net loader).
export { createArenaClient } from './arena';
// I-12 (story 2-1): the friend room. The net runtime (Trystero) loads only when one of these is called.
export { createHostClient } from './host';
export { createGuestClient } from './guest';
export { clearActiveGuestRoom, getActiveGuestRoom } from './active-room';
export { getDevTap } from './dev-tap';
export type { DevTap } from './dev-tap';
export { prewarmPracticeHost } from './shared-host';
export { createFakeClient, FAKE_SCENARIOS } from './fake';
export type { FakeClient } from './fake';

// net re-exports (app never imports net — code-structure section 3, T-005). The pure ones are static; diagnose
// loads the net runtime on first use, so a page that never calls it never fetches Trystero (module_shape).
export { formatRoomCode, parseRoomCode, relayOrigins } from '@/net';
export type { Diagnosis } from './diagnose';
export { diagnose } from './diagnose';
