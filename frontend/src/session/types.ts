// Public shapes of the session module (api.session.v1 — the only game API the UI subscribes to).
//
// The UI reads a ClientSnapshot through useSyncExternalStore(client.subscribe, client.getSnapshot): the
// snapshot is immutable and getSnapshot returns the SAME reference until something changed. Every action
// method that the contract types as Promise<Ack> resolves {ok:true} or {ok:false, code} and never rejects.
import type { DeviceStore, HandStore, LocalProfile } from '@/storage';
import type { BotDecider } from '@/host';
import type * as ConfigModule from '@/config';
import type {
  BotSpec,
  ChatLine,
  ConnStage,
  EngineAction,
  ErrorCode,
  NoticeCode,
  PlayerView,
  Reaction,
  RoomSettings,
  RoomSummary,
  SeatEntry,
  SeatIndex,
} from '@checky/engine/protocol';

export type Ack = { ok: true } | { ok: false; code: ErrorCode };

export interface InviteInfo {
  code: string;
  display: string;
  link: string;
}

export interface ClientNotice {
  code: NoticeCode;
  p: Record<string, unknown>;
  atMs: number;
}

export interface ReactionLine {
  id: number;
  seat: SeatIndex | null;
  name: string;
  code: Reaction;
  atMs: number;
}

export interface ClientSnapshot {
  conn: {
    stage: ConnStage;
    error: ErrorCode | null;
    hostLost: null | { startedAtMs: number; deadlineMs: number };
    reconnecting: boolean;
    /** True only when this tab was rejected as the host's own other tab (H.REJECT E-JOIN-OTHER-TAB, F-JN-03). */
    hostTab: boolean;
  };
  view: PlayerView | null;
  /** Last 100 lines, memory only. */
  chat: ChatLine[];
  /** Last 20. */
  notices: ClientNotice[];
  host: null | { invite: InviteInfo; selfOnline: boolean };
  closed: RoomSummary | null;
  /** Emoji reactions, last 20, oldest first. Absent = none yet. */
  reactions?: ReactionLine[];
  /**
   * The room moved to another device (host handover). The app ends this client's session and begins the next one:
   * become_host = this device runs the room now; become_guest = join the same code again as a guest (my seat is kept);
   * left = I handed it over and went.
   */
  handover?: null | { kind: 'become_host'; client: HostTableClient; settings: RoomSettings } | { kind: 'become_guest'; code: string } | { kind: 'left' };
  /** Non-fatal Worker error shown as a screen (E-ENG-INVARIANT). Cleared when the next hand starts. */
  alert: null | { code: ErrorCode; atMs: number };
}

export interface TableClient {
  getSnapshot(): ClientSnapshot;
  subscribe(listener: () => void): () => void;
  act(action: EngineAction): Promise<Ack>;
  sit(mode: 'out' | 'in'): void;
  refill(): void;
  leave(): Promise<void>;
  /** Watching -> this seat. entry matters only while a game runs: 'now' = from the next hand, 'next_bb' = when the big blind comes. */
  takeSeat(seat: SeatIndex, entry: SeatEntry): Promise<Ack>;
  /** Seated -> watching; a running hand is folded. */
  standUp(): void;
  /** Show my cards of the hand that just ended (view.me.canShow). */
  showCards(): void;
  react(code: Reaction): void;
  chat(text: string): Promise<Ack>;
  inviteInfo(): InviteInfo | null;
  dispose(): void;
}

export interface PracticeTableClient extends TableClient {
  /** Between hands: deal at once. */
  dealNow(): void;
  /** After I folded: the bots finish this hand without pauses. */
  fastForward(): void;
  /** In a hand: pause after it (pending). Between hands: pause now. */
  pause(): void;
  /** Pending pause: cancel it. PAUSED: resume (sits me back in first when I was sitting out). */
  resume(): void;
  /** Applied with the next H.VIEW (room.settings) plus a local N-SETTINGS (MA-R1-07). */
  setOption(opt: { liveEquity?: boolean; botChatter?: boolean }): void;
}

export interface ArenaTableClient extends TableClient {
  /** Between hands: deal at once. */
  dealNow(): void;
  /** Stops before the next bot decision (pause_rule.arena); hiding the tab does the same. */
  pause(): void;
  /** Cancels a pending pause, or continues from where it stopped (+ N-RESUMED). Never automatic. */
  resume(): void;
}

export interface HostTableClient extends TableClient {
  /** Between hands: deal at once. */
  dealNow(): void;
  /** Give the room to the guest on this seat (after the running hand). Resolves when it was accepted or refused. */
  handover(seat: SeatIndex, opts: { leave: boolean }): Promise<Ack>;
  start(): Promise<Ack>;
  pause(): void;
  resume(): void;
  close(mode: 'after_hand' | 'now'): void;
  lock(on: boolean): void;
  kick(seat: SeatIndex): void;
  setBlinds(sb: number, bb: number): void;
  setOption(opt: { liveEquity?: boolean; botChatter?: boolean }): void;
  addBot(seat: SeatIndex | null, spec: BotSpec): Promise<Ack>;
  updateBot(seat: SeatIndex, spec: BotSpec): Promise<Ack>;
  removeBot(seat: SeatIndex): Promise<Ack>;
  invite(): InviteInfo;
}

/**
 * The slice of the lead's config module that session uses. app/composition.ts can pass the module namespace
 * itself (`import * as config from '@/config'`); tests pass a literal with DV shortcuts and a debugLog spy.
 */
export type AppConfig = Pick<typeof ConfigModule, 'defaults' | 'APP_VERSION' | 'debugLog' | 'getE2EHooks'>;

export interface SessionDeps {
  /**
   * Optional (M3A-12). LLM bots of rooms this device runs (host, practice, arena) ask it through the room's bot bridge;
   * without it they are decided by the rule bot (source 'rule', D-P11). Its notices go to this device's snapshot.
   */
  botDecider?: BotDecider;
  hands: HandStore;
  device: DeviceStore;
  config: AppConfig;
}

/** A-SES-HOST (friend room host). settings.turnSeconds must be 15 | 30 | 60. */
export interface HostOptions {
  /** Open the room watching (big screen): the host takes no seat. */
  watch?: boolean;
  settings: RoomSettings;
  profile: LocalProfile;
  deps: SessionDeps;
}

/** A-SES-GUEST. `code` is what the user typed or the link carried; it goes through parseRoomCode first. */
export interface GuestOptions {
  code: string;
  profile: LocalProfile;
  deps: SessionDeps;
}

/** A-SES-ARENA (I-18). bots: 2..6 (seatCount = bots.length); settings.turnSeconds is not used (no human turn). */
export interface ArenaOptions {
  settings: RoomSettings;
  bots: BotSpec[];
  deps: SessionDeps;
}

export interface PracticeOptions {
  settings: RoomSettings;
  /** 1..5 bots; seatCount becomes bots.length + 1 whatever settings.seatCount says (M3A-15). */
  bots: BotSpec[];
  profile: LocalProfile;
  deps: SessionDeps;
}
