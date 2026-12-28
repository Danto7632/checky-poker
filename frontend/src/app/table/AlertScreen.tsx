// E-ENG-INVARIANT (snapshot.alert, screen — ui-spec X-01 E-ENG-INVARIANT): the engine voided the hand (stacks back to
// the hand start) and paused the room. The contract (MA-R1-06) says the room is NOT closed: Resume continues. Exits by
// room: practice — Start again (a new table with the same settings) and Leave; friend-room host — Close room… (R-08);
// arena (MA-R1-06, 3-3 AC-15) — Stop watching.
// A guest never gets this screen (no alert; the table shows the "cancelled" banner and the paused pill). Icon --warn:
// chips are restored and play can go on. Details carry the code and a copyable diagnostics text (codes and timings
// only).
import { useMemo, useRef } from 'react';
import type { ErrorCode } from '@/config';
import { useT } from '../i18n/useT';
import { buildDiagnostics } from '../shell/diagnostics';
import { Button } from '../ui/Button';
import { ErrorState } from '../ui/ErrorState';

export interface AlertScreenProps {
  code: ErrorCode;
  onResume: () => void;
  /** Practice: Start again + Leave. Friend host: Close room… */
  exits: { kind: 'practice'; onRestart: () => void; onLeave: () => void } | { kind: 'host'; onCloseRoom: () => void } | { kind: 'arena'; onLeave: () => void };
}

export function AlertScreen({ code, onResume, exits }: AlertScreenProps) {
  const t = useT();
  const text = useMemo(() => JSON.stringify(buildDiagnostics(code)), [code]);
  const area = useRef<HTMLTextAreaElement>(null);
  const copy = () => {
    // Clipboard can be refused (permissions, insecure context): select the text so it can be copied by hand.
    navigator.clipboard?.writeText(text).catch(() => area.current?.select()) ?? area.current?.select();
  };
  return (
    <main className="min-h-(--app-h) bg-background">
      <ErrorState
        testId="T-01.alert"
        tone="warn"
        title={t('invariant.title')}
        body={t('invariant.body')}
        code={code}
        detailsLabel={t('fail.details')}
        details={
          <div className="mt-2 flex flex-col gap-2">
            <textarea ref={area} readOnly value={text} rows={3} aria-label={t('fail.copyDiag')} className="w-full rounded-md border border-border bg-input p-2 font-mono text-micro text-foreground" />
            <Button size="sm" onClick={copy} data-testid="T-01.copyDiag">
              {t('fail.copyDiag')}
            </Button>
          </div>
        }
        actions={
          <>
            <Button variant="primary" onClick={onResume} data-testid="T-01.alertResume">
              {t('table.resume')}
            </Button>
            {exits.kind === 'practice' ? (
              <>
                <Button onClick={exits.onRestart} data-testid="T-01.alertRestart">
                  {t('practice.crash.cta')}
                </Button>
                <Button variant="ghost" onClick={exits.onLeave} data-testid="T-01.alertLeave">
                  {t('table.leave')}
                </Button>
              </>
            ) : exits.kind === 'arena' ? (
              <Button variant="ghost" onClick={exits.onLeave} data-testid="T-01.alertLeave">
                {t('arena.leave')}
              </Button>
            ) : (
              <Button variant="ghost" onClick={exits.onCloseRoom} data-testid="T-01.alertClose">
                {t('menu.close')}
              </Button>
            )}
          </>
        }
      />
    </main>
  );
}
