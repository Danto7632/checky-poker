// R-04 connection failure (ui-spec-entry R-04, SS13, US17 AC2/AC4, MS-R1-6 / SC8). An ErrorState per variant:
// title, body, "Try these" (2-3 tips), Try again (primary) + Practice alone, the Connection tips link (/help/connect)
// and a collapsed Details with the code, the step timings and "Copy diagnostics".
// Words: no relay / ICE / NAT / TURN / SDP / WebRTC in title, body or tips (US17 AC4) — the code is inside Details
// only. Variants by conn.error:
//   relay  E-NET-RELAY-UNREACHABLE, E-NET-RELAY-REGISTER (host: Try again returns to R-01 with the same settings)
//   room   E-NET-HOST-NOT-FOUND        direct  E-NET-ICE-FAILED
//   seat   E-NET-SEAT-TIMEOUT, E-NET-HOST-GONE (welcomed, then the host went quiet before the first view: we did reach
//          the host and the room, so neither relay nor room wording is true — w5-r1-design-pre 9.3)
// Any other network code in `failed` falls back to relay (the "no one answered" wording). Offline when the failure
// arrives (navigator.onLine false) -> relay whatever the code: session's DV19 limits run on while offline, and the room
// wording ("the host may have closed it") would blame the host for my own connection (9.2). Details keep the real code.
// Diagnostics (api.config.v1, D-B8): shell/diagnostics.ts buildDiagnostics with the steps the screen saw and
// session diagnose() (relaysOpen, relaysTotal, natHint, turn, online — no IP). diagnose() runs once when the screen
// appears; until it answers (or if it fails) the copy says 0 relays / unknown, so the button never waits. turn
// (U-R1-7) only says whether that attempt had TURN servers; failing to get them is silent here (STUN only, no code).
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { ErrorCode } from '@/config';
import type { Diagnosis } from '@/session';
import { useI18n, type MessageKey } from '../i18n/useT';
import { buildDiagnostics } from '../shell/diagnostics';
import { Button } from '../ui/Button';
import { ErrorState } from '../ui/ErrorState';

export type FailVariant = 'relay' | 'room' | 'direct' | 'seat';

const BY_CODE: Partial<Record<ErrorCode, FailVariant>> = {
  'E-NET-RELAY-UNREACHABLE': 'relay',
  'E-NET-RELAY-REGISTER': 'relay',
  'E-NET-HOST-NOT-FOUND': 'room',
  'E-NET-ICE-FAILED': 'direct',
  'E-NET-SEAT-TIMEOUT': 'seat',
  'E-NET-HOST-GONE': 'seat',
};

export function failVariant(code: ErrorCode): FailVariant {
  return BY_CODE[code] ?? 'relay';
}

/** ui-spec writes a variant's tips as one line joined by " · " (en) or "・" (ja); one list item each. */
export function splitTips(text: string): string[] {
  return text
    .split(/ · |・/)
    .map((s) => s.trim())
    .filter((s) => s !== '');
}

export interface StageTime {
  stage: string;
  ms: number;
}

export interface ConnectFailureProps {
  code: ErrorCode;
  /** Time spent in each connection step this screen's client went through (JoinScreen records them). */
  stages: readonly StageTime[];
  diagnose: () => Promise<Diagnosis>;
  onRetry: () => void;
  onPractice: () => void;
}

export function ConnectFailure({ code, stages, diagnose, onRetry, onPractice }: ConnectFailureProps) {
  const { t, lang } = useI18n();
  // Read once, as the failure arrives (this screen mounts with it): coming back online later does not reword it.
  const [offlineAtFailure] = useState(() => typeof navigator !== 'undefined' && navigator.onLine === false);
  const variant = offlineAtFailure ? 'relay' : failVariant(code);
  const key = (part: 'title' | 'body' | 'tips') => `fail.${variant}.${part}` as MessageKey;
  const [diagnosis, setDiagnosis] = useState<Diagnosis | null>(null);
  useEffect(() => {
    let live = true;
    diagnose().then(
      (d) => live && setDiagnosis(d),
      () => undefined, // the copy keeps the "unknown" values
    );
    return () => {
      live = false;
    };
  }, [diagnose]);
  const text = useMemo(() => JSON.stringify(buildDiagnostics(code, { stages, diagnosis })), [code, stages, diagnosis]);
  const area = useRef<HTMLTextAreaElement>(null);
  const copy = () => {
    // Clipboard can be refused (permissions, insecure context): select the text so it can be copied by hand.
    navigator.clipboard?.writeText(text).catch(() => area.current?.select()) ?? area.current?.select();
  };
  const seconds = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 });
  return (
    <main className="min-h-(--app-h) bg-background">
      <ErrorState
        testId={`R-04.${variant}`}
        title={t(key('title'))}
        body={t(key('body'))}
        code={code}
        detailsLabel={t('fail.details')}
        details={
          <div className="mt-2 flex flex-col gap-2">
            {stages.length > 0 ? (
              <ul className="font-mono text-micro" data-testid="R-04.stages">
                {stages.map((s) => (
                  <li key={s.stage}>
                    {s.stage} {seconds.format(s.ms / 1000)} s
                  </li>
                ))}
              </ul>
            ) : null}
            <textarea ref={area} readOnly value={text} rows={4} aria-label={t('fail.copyDiag')} className="w-full rounded-md border border-border bg-input p-2 font-mono text-micro text-foreground" />
            <Button size="sm" className="self-start" onClick={copy} data-testid="R-04.copyDiag">
              {t('fail.copyDiag')}
            </Button>
            <p className="text-micro">{t('fail.diagNote')}</p>
          </div>
        }
        actions={
          <>
            <Button variant="primary" onClick={onRetry} data-testid="R-04.retry">
              {t('fail.retry')}
            </Button>
            <Button onClick={onPractice} data-testid="R-04.practice">
              {t('fail.practice')}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-2">
          <h2 className="text-body font-semibold">{t('fail.tryThese')}</h2>
          <ul className="flex list-disc flex-col gap-1 pl-5 text-body text-muted-foreground" data-testid="R-04.tips">
            {splitTips(t(key('tips'))).map((tip) => (
              <li key={tip}>{tip}</li>
            ))}
          </ul>
          <Link to="/help/connect" className="inline-flex min-h-11 items-center self-start text-small text-info underline" data-testid="R-04.helpLink">
            {t('fail.tips')}
          </Link>
        </div>
      </ErrorState>
    </main>
  );
}
