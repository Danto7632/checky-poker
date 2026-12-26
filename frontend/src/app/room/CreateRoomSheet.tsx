// R-01 open a room (ui-spec-entry R-01, US4 AC1/AC2/AC6, FS-HOST-1, FS-HL-4). A sheet over H-01 (a 520 modal from
// 768 px — it is a form): four choices with their help lines, the keep-open info banner, Cancel / Open room.
// Defaults are the DV values: 6 seats (DV1), blinds 50/100 (DV2), 100 BB = 10,000 chips (DV3), 30 s a turn (DV4
// friend — 15 / 30 / 60 only: "No limit" is practice-only, D28/D30). A prefill ("Same settings, new room", R-04
// relay "Try again") shows the same values plus "Same settings as the last room"; a prefill with turnSeconds null
// (or a value the sheet does not offer) falls back to the default, so this sheet never sends null (AF-01).
// Open room = loading "Opening…" until onOpen settles; the caller creates the host client and moves to /host.
// Live odds start off in a friend room (DV27); the host turns them on from the table menu.
// Modes (ux37): Game Normal / Tournament (+ minutes per blind level), what watchers see of the cards (default Live
// for a tournament, After each hand otherwise, until the host picks one), and "Open on a big screen" (host watches).
import { useEffect, useState } from 'react';
import { TOURNAMENT_MINUTES, type RoomSettings, type SpectatorCards, type TournamentMinutes } from '@checky/engine/protocol';
import { defaults } from '@/config';
import { useI18n } from '../i18n/useT';
import { formatChips } from '../table/format';
import { Banner } from '../ui/Banner';
import { Button } from '../ui/Button';
import { Segmented } from '../ui/Segmented';
import { Sheet } from '../ui/Sheet';
import { Toggle } from '../ui/Toggle';
import { BLIND_PRESETS } from './presets';

interface Choice {
  seats: number;
  blinds: number; // index into BLIND_PRESETS
  stackBb: number; // DV3 option
  turn: number; // DV4.friend option
  tournament: boolean;
  minutes: TournamentMinutes;
  /** null = the default for the game (live for a tournament, after each hand otherwise). */
  spectator: SpectatorCards | null;
}

const DEFAULT_MINUTES: TournamentMinutes = 5;
const SPECTATOR_OPTIONS: readonly SpectatorCards[] = ['live', 'after', 'hidden'];
const SPECTATOR_TEST_IDS: Record<SpectatorCards, string> = { live: 'R-01.watchLive', after: 'R-01.watchAfter', hidden: 'R-01.watchHidden' };
const isMinutes = (m: unknown): m is TournamentMinutes => (TOURNAMENT_MINUTES as readonly unknown[]).includes(m);

/** What watchers see when the host has not picked: live cards for a tournament, after each hand for a normal game. */
export function spectatorFor(choice: Pick<Choice, 'tournament' | 'spectator'>): SpectatorCards {
  return choice.spectator ?? (choice.tournament ? 'live' : 'after');
}

function defaultChoice(): Choice {
  const blinds = BLIND_PRESETS.findIndex(([sb, bb]) => sb === defaults.DV2.sb && bb === defaults.DV2.bb);
  return {
    seats: defaults.DV1.default,
    blinds: Math.max(0, blinds),
    stackBb: defaults.DV3.defaultBb,
    turn: defaults.DV4.friend.default,
    tournament: false,
    minutes: DEFAULT_MINUTES,
    spectator: null,
  };
}

/** The sheet's choice for a prefill; every value the sheet cannot show falls back to its default. */
export function choiceFrom(prefill: RoomSettings | null): Choice {
  const d = defaultChoice();
  if (prefill === null) return d;
  const blinds = BLIND_PRESETS.findIndex(([sb, bb]) => sb === prefill.sb && bb === prefill.bb);
  const stackBb = prefill.bb > 0 ? prefill.startStack / prefill.bb : NaN;
  const turn = prefill.turnSeconds;
  return {
    seats: prefill.seatCount >= defaults.DV1.min && prefill.seatCount <= defaults.DV1.max ? prefill.seatCount : d.seats,
    blinds: blinds < 0 ? d.blinds : blinds,
    stackBb: (defaults.DV3.bbOptions as readonly number[]).includes(stackBb) ? stackBb : d.stackBb,
    turn: turn !== null && (defaults.DV4.friend.options as readonly number[]).includes(turn) ? turn : d.turn,
    tournament: isMinutes(prefill.tournamentMinutes),
    minutes: isMinutes(prefill.tournamentMinutes) ? prefill.tournamentMinutes : d.minutes,
    spectator: prefill.spectatorCards !== undefined && SPECTATOR_OPTIONS.includes(prefill.spectatorCards) ? prefill.spectatorCards : null,
  };
}

const FRIEND_TURNS = [15, 30, 60] as const;
const friendTurn = (s: number): s is (typeof FRIEND_TURNS)[number] => (FRIEND_TURNS as readonly number[]).includes(s);

export function settingsFrom(choice: Choice): RoomSettings {
  const [sb, bb] = BLIND_PRESETS[choice.blinds] ?? [defaults.DV2.sb, defaults.DV2.bb];
  const turn = friendTurn(choice.turn) ? choice.turn : 30;
  return {
    seatCount: choice.seats,
    sb,
    bb,
    startStack: bb * choice.stackBb,
    turnSeconds: turn,
    liveEquity: defaults.DV27.friend,
    botChatter: true,
    spectatorCards: spectatorFor(choice),
    ...(choice.tournament ? { tournamentMinutes: choice.minutes } : {}),
  };
}

export interface OpenRoomOptions {
  /** Open on a big screen: the host only watches (HostOptions.watch). */
  watch: boolean;
}

export interface CreateRoomSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** "Same settings" values, or null for the defaults. */
  prefill: RoomSettings | null;
  /** Creates the room; the sheet shows "Opening…" until it settles. */
  onOpen: (settings: RoomSettings, opts: OpenRoomOptions) => Promise<void>;
  /** Shown above the buttons when opening failed before a room existed. */
  error: string | null;
}

export function CreateRoomSheet({ open, onOpenChange, prefill, onOpen, error }: CreateRoomSheetProps) {
  const { t, lang } = useI18n();
  const [choice, setChoice] = useState(() => choiceFrom(prefill));
  const [busy, setBusy] = useState(false);
  const [bigScreen, setBigScreen] = useState(false);
  useEffect(() => {
    if (open) setChoice(choiceFrom(prefill));
  }, [open, prefill]);
  const set = (part: Partial<Choice>) => setChoice((c) => ({ ...c, ...part }));
  const [, bb] = BLIND_PRESETS[choice.blinds] ?? [0, defaults.DV2.bb];
  const n = (v: number) => new Intl.NumberFormat(lang).format(v);
  const submit = () => {
    if (busy) return;
    setBusy(true);
    void onOpen(settingsFrom(choice), { watch: bigScreen }).finally(() => setBusy(false));
  };
  return (
    <Sheet open={open} onOpenChange={(o) => !busy && onOpenChange(o)} title={t('create.title')} closeLabel={t('common.close')} testId="R-01.sheet" variant="modal">
      <div className="flex flex-col gap-5">
        {prefill !== null ? (
          <p className="text-small text-muted-foreground" data-testid="R-01.same">
            {t('create.same')}
          </p>
        ) : null}
        <div className="flex flex-col gap-1">
          <Segmented
            label={t('create.game')}
            value={choice.tournament ? 'tournament' : 'normal'}
            onChange={(v) => set({ tournament: v === 'tournament' })}
            options={[
              { value: 'normal', label: t('create.game.normal'), testId: 'R-01.gameNormal' },
              { value: 'tournament', label: t('create.game.tournament'), testId: 'R-01.gameTournament' },
            ]}
          />
          {choice.tournament ? <p className="text-small text-muted-foreground">{t('create.game.help')}</p> : null}
        </div>
        {choice.tournament ? (
          <Segmented
            label={t('create.levelMinutes')}
            value={String(choice.minutes)}
            onChange={(v) => {
              const m = Number(v);
              if (isMinutes(m)) set({ minutes: m });
            }}
            options={TOURNAMENT_MINUTES.map((m) => ({
              value: String(m),
              label: t('create.levelMinutes.opt', { m: n(m) }),
              srLabel: t('create.levelMinutes.opt.sr', { m: n(m) }),
              testId: `R-01.level${m}`,
            }))}
          />
        ) : null}
        <div className="flex flex-col gap-1">
          <Segmented
            label={t('create.seats')}
            value={String(choice.seats)}
            onChange={(v) => set({ seats: Number(v) })}
            options={Array.from({ length: defaults.DV1.max - defaults.DV1.min + 1 }, (_, i) => {
              const v = defaults.DV1.min + i;
              return { value: String(v), label: n(v), testId: `R-01.seats${v}` };
            })}
          />
          <p className="text-small text-muted-foreground">{t('create.seats.help')}</p>
        </div>
        <Segmented
          label={t('create.blinds')}
          value={String(choice.blinds)}
          onChange={(v) => set({ blinds: Number(v) })}
          options={BLIND_PRESETS.map(([sb, b], i) => ({ value: String(i), label: `${formatChips(sb, lang)}/${formatChips(b, lang)}`, testId: `R-01.blinds${b}` }))}
        />
        <div className="flex flex-col gap-1">
          <Segmented
            label={t('create.stack')}
            value={String(choice.stackBb)}
            onChange={(v) => set({ stackBb: Number(v) })}
            options={defaults.DV3.bbOptions.map((v) => ({ value: String(v), label: `${n(v)} BB`, testId: `R-01.stack${v}` }))}
          />
          <p className="num text-small text-muted-foreground" data-testid="R-01.stackHelp">
            {t('create.stack.help', { chips: formatChips(bb * choice.stackBb, lang) })}
          </p>
        </div>
        <Segmented
          label={t('create.turn')}
          value={String(choice.turn)}
          onChange={(v) => set({ turn: Number(v) })}
          options={defaults.DV4.friend.options.map((s) => ({
            value: String(s),
            label: t('create.turn.opt', { s: n(s) }),
            srLabel: t('create.turn.opt.sr', { s: n(s) }),
            testId: `R-01.turn${s}`,
          }))}
        />
        <Segmented
          label={t('create.spectator')}
          value={spectatorFor(choice)}
          onChange={(v) => {
            const c = SPECTATOR_OPTIONS.find((o) => o === v);
            if (c) set({ spectator: c });
          }}
          options={SPECTATOR_OPTIONS.map((o) => ({ value: o, label: t(`create.spectator.${o}`), testId: SPECTATOR_TEST_IDS[o] }))}
        />
        <Toggle
          label={t('create.bigScreen')}
          description={t('create.bigScreen.help')}
          checked={bigScreen}
          onCheckedChange={setBigScreen}
          testId="R-01.bigScreen"
        />
        <Banner tone="info">{t('create.keepOpen')}</Banner>
        {error !== null ? (
          <Banner tone="critical" testId="R-01.error">
            {error}
          </Banner>
        ) : null}
        <div className="flex flex-col-reverse gap-2 md:flex-row md:justify-end">
          <Button onClick={() => onOpenChange(false)} disabled={busy} data-testid="R-01.cancel">
            {t('common.cancel')}
          </Button>
          <Button variant="primary" onClick={submit} loading={busy} data-testid="R-01.open">
            {busy ? t('create.opening') : t('create.cta')}
          </Button>
        </div>
      </div>
    </Sheet>
  );
}
