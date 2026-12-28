// R-03 connection steps (ui-spec-entry R-03, US17 AC1, FS-JOIN-2..4). The whole screen is the loading state: logo,
// "Joining a room" + the code (mono), three steps, one banner at most, Cancel. Session measures the step limits (DV19
// v1.2: relays 10 s, finding the room + direct connection 20 s, seat 5 s) and moves to failed; nothing is timed here.
// The stepper only takes the step the screen chose (JoinScreen maps conn.stage — w5-r1-design-pre 9.6): that step is
// in progress (spinner, still under reduced motion: ui/Spinner; aria-current="step"), earlier ones are done (check),
// later ones wait (empty circle). There is no "all three done" state: done is the table appearing.
// "Trying another route" (join.step.connect.turn) is not drawn: TURN came in with U-R1-7 (ADR-0006) as plain ICE
// servers with no UI change, so a relayed connection is just this step; the key stays reserved (render 0).
import { Check, Circle } from 'lucide-react';
import { Logo } from '../brand/Logo';
import { useT, type MessageKey } from '../i18n/useT';
import { Banner } from '../ui/Banner';
import { Button } from '../ui/Button';
import { Spinner } from '../ui/Spinner';

export type JoinStep = 'find' | 'connect' | 'seat';

const STEPS: readonly [JoinStep, MessageKey][] = [
  ['find', 'join.step.find'],
  ['connect', 'join.step.connect'],
  ['seat', 'join.step.seat'],
];

export function ConnectStepper({ step }: { step: JoinStep }) {
  const t = useT();
  const now = STEPS.findIndex(([s]) => s === step);
  return (
    <ol className="flex flex-col gap-3" data-testid="R-03.steps">
      {STEPS.map(([s, key], i) => (
        <li key={s} aria-current={i === now ? 'step' : undefined} className={i > now ? 'flex items-center gap-3 text-muted-foreground' : 'flex items-center gap-3 text-foreground'}>
          <span aria-hidden="true" className="inline-flex size-6 items-center justify-center">
            {i < now ? <Check width={20} height={20} className="text-good" /> : i === now ? <Spinner size={20} /> : <Circle width={16} height={16} />}
          </span>
          <span className={i === now ? 'text-body font-semibold' : 'text-body'}>{t(key)}</span>
        </li>
      ))}
    </ol>
  );
}

/** The one R-03 banner (ui-spec-entry R-03, w5-r1-design-pre 9.2/9.3); the screen picks it, offline first. */
export type JoinNotice = 'offline' | 'hostLost' | null;

/**
 * The R-03 screen around the steps. `display` = the room code as XXXXX-XXXXX. `notice` = the warn banner between the
 * steps and Cancel, no close button, read once as it appears (Banner): `offline` — the device lost its network
 * mid-join (E-NET-OFFLINE; table.offline says why nothing moves) · `hostLost` — welcomed, but the host went quiet
 * before the first view (title hostLost.title only: its body "The game is paused" does not fit someone who never saw
 * the table). The step keeps its spinner under either: waiting for it is still what happens.
 */
export function JoiningScreen({ step, display, notice = null, onCancel }: { step: JoinStep; display: string; notice?: JoinNotice; onCancel: () => void }) {
  const t = useT();
  return (
    <main className="flex min-h-(--app-h) items-center justify-center bg-background px-4" data-testid="R-03.screen">
      <section className="flex w-full max-w-gate flex-col gap-6">
        <Logo variant="lockup" height={28} label={t('brand.name')} />
        <div className="flex flex-col gap-1">
          <h1 className="text-title font-semibold">{t('join.title')}</h1>
          <p className="font-mono text-body text-muted-foreground" data-testid="R-03.code">
            {t('join.code', { code: display })}
          </p>
        </div>
        <ConnectStepper step={step} />
        {notice === 'offline' ? (
          <Banner tone="warn" testId="R-03.offline">
            {t('table.offline')}
          </Banner>
        ) : notice === 'hostLost' ? (
          <Banner tone="warn" title={t('hostLost.title')} testId="R-03.hostLost" />
        ) : null}
        <Button variant="ghost" className="self-start" onClick={onCancel} data-testid="R-03.cancel">
          {t('common.cancel')}
        </Button>
      </section>
    </main>
  );
}
