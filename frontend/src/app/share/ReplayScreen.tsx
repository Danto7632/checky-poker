// SH-02 shared replay / SH-03 link error at /replay (ui-spec SH-02·SH-03, SS26, US39·US40·US41, FS-RPL-1..6).
// boot.ts moved `#1.<payload>` off the address bar into sessionStorage cp.replay.v1 before anything ran (A-APP-BOOT);
// this screen exists only behind the gate, so the link is decoded after the notice was accepted (SS26 rule 1). The
// value stays in cp.replay.v1, so a reload shows the same hand; a new link pasted into this tab (hashchange — boot
// captures it the same way) replaces it.
// The whole path is local: decodeShare (no storage, no network) -> replayFrames -> the table pieces. No session, net or
// ai code is loaded here: the Hero verdict loads the review services (review/load.ts, @/ai) only when pressed (AC-8),
// and the ai module itself makes a request only when the user asks for coaching with a key (SC10 — static assets
// only while watching).
// Decoder results are drawn as they are: the record's ids, `shared`, `no: null`, ranks and bot metadata come from the
// decoder (D-43-7), and "Save to my history" stores exactly that record.
// States: decoding -> stage skeleton · E-SHR-* -> SH-03 (no side effect) · ok -> autoplay from the start (reduced
// motion: paused, Play starts it) · Hero made no decision (an arena hand, Hero = -1, or Hero only posted blinds) -> no
// verdict button and no DecisionPanel.
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { replayFrames, type HandRecordV1, type ReplayFrame } from '@checky/engine/record';
import { decodeShare } from '@/share';
import { SoundButton } from '../audio/SoundButton';
import { Logo } from '../brand/Logo';
import { useI18n } from '../i18n/useT';
import { outcomesFromRecord } from '../reveal/format';
import { RevealPanel } from '../reveal/RevealPanel';
import { CoachPanel } from '../review/CoachPanel';
import { DecisionPanel } from '../review/DecisionPanel';
import { loadReviewServices } from '../review/load';
import { decisionAt, frameOfAction, myDecisions } from '../review/record';
import { ReplayControls } from '../review/ReplayControls';
import { ReplayStage } from '../review/ReplayStage';
import type { ReviewServices } from '../review/services';
import { useReplay } from '../review/useReplay';
import { bootDestination, REPLAY_KEY } from '../shell/boot';
import { useServices } from '../shell/ServicesProvider';
import { BigBlindProvider } from '../table/chips';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Skeleton } from '../ui/Skeleton';
import { showToast } from '../ui/Toast';
import { LinkErrorScreen, type LinkErrorCode } from './LinkErrorScreen';
import { ReplayEndCta } from './ReplayEndCta';

/** The share fragment boot captured: cp.replay.v1, else this page's own capture when sessionStorage is unusable. */
export function readReplayFragment(): string | null {
  try {
    const v = window.sessionStorage.getItem(REPLAY_KEY);
    if (v !== null && v !== '') return v;
  } catch {
    // storage refused (privacy settings): fall back to the in-memory capture below
  }
  return bootDestination.route === '/replay' ? bootDestination.secret : null;
}

type Decoded = { ok: true; record: HandRecordV1; frames: ReplayFrame[] } | { ok: false; code: LinkErrorCode };

async function decode(fragment: string | null): Promise<Decoded> {
  if (fragment === null) return { ok: false, code: 'E-SHR-CORRUPT' };
  const r = await decodeShare(fragment).catch(() => ({ ok: false as const, code: 'E-SHR-CORRUPT' as const }));
  if (!r.ok) return r;
  try {
    return { ok: true, record: r.record, frames: replayFrames(r.record) };
  } catch {
    return { ok: false, code: 'E-SHR-CORRUPT' }; // the decoder already replays every link; this is belt and braces
  }
}

const failedCompute = () => Promise.reject(new Error('review services did not load'));

function SharedReplay({ record, frames }: { record: HandRecordV1; frames: ReplayFrame[] }) {
  const { t, td } = useI18n();
  const { services: app } = useServices();
  const replay = useReplay(frames, 0, true);
  const hero = useMemo(() => myDecisions(record), [record]);
  const [verdict, setVerdict] = useState(false);
  const [review, setReview] = useState<ReviewServices | null | 'failed'>(null);
  const here = decisionAt(record, frames[replay.i]);
  const [picked, setPicked] = useState(hero[0] ?? null);
  useEffect(() => {
    if (here !== null) setPicked(here);
  }, [here]);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  const openVerdict =
    hero.length === 0
      ? null
      : () => {
          replay.go(frameOfAction(frames, hero[0]!.i));
          setVerdict(true);
          if (review === null || review === 'failed') {
            loadReviewServices().then(setReview, () => setReview('failed'));
          }
        };
  const save = () => {
    setSaving(true);
    app.storage.hands.put(record).then(
      () => {
        setSaving(false);
        setSaved(true);
      },
      (e: unknown) => {
        setSaving(false);
        // hands.put refuses a write with a storage code (E-STO-QUOTA in practice); its sentence says what to do.
        const code = typeof e === 'object' && e !== null ? (e as { code?: unknown }).code : undefined;
        if (typeof code === 'string' && code.startsWith('E-STO-')) showToast(td(`err.${code}`));
      },
    );
  };
  const decision = here ?? picked;
  const services = review === 'failed' ? null : review;
  const reveals = record.botReveals.length > 0 ? <RevealPanel reveals={record.botReveals} outcomes={outcomesFromRecord(record)} handLabel={null} /> : null;
  return (
    <>
      <Badge tone="info" caps={false} wrap data-testid="SH-02.badge">
        {t('replay.badge')}
      </Badge>
      <ReplayStage record={record} frame={frames[replay.i]!} />
      <ReplayControls
        replay={replay}
        screen="SH-02"
        extra={
          openVerdict !== null ? (
            <Button variant="ghost" size="sm" onClick={openVerdict} data-testid="SH-02.verdict">
              {t('replay.end.verdict')}
            </Button>
          ) : null
        }
      />
      {verdict && decision !== null ? (
        <DecisionPanel record={record} decision={decision} heading="replay.decision" compute={review === 'failed' ? failedCompute : (services?.computeMetricsAt ?? null)} screen="SH-02">
          {review !== 'failed' ? <CoachPanel record={record} services={services} focus={hero.map((a) => a.i)} autoRequest screen="SH-02" /> : null}
        </DecisionPanel>
      ) : null}
      {reveals}
      <ReplayEndCta onVerdict={openVerdict} saved={saved} saving={saving} onSave={save} />
    </>
  );
}

export default function ReplayScreen() {
  const { t } = useI18n();
  const [fragment, setFragment] = useState(readReplayFragment);
  const [decoded, setDecoded] = useState<{ fragment: string | null; result: Decoded } | null>(null);
  useEffect(() => {
    const onHash = () => setFragment(readReplayFragment());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  useEffect(() => {
    let live = true;
    void decode(fragment).then((result) => live && setDecoded({ fragment, result }));
    return () => {
      live = false;
    };
  }, [fragment]);

  const ready = decoded !== null && decoded.fragment === fragment ? decoded.result : null;
  return (
    <div className="flex min-h-(--app-h) flex-col bg-background">
      <header className="sticky top-0 z-(--z-hud) border-b border-border bg-background">
        <div className="mx-auto flex h-12 max-w-app items-center justify-between gap-4 px-4 md:h-14">
          <Link to="/app" aria-label={t('brand.name')} className="inline-flex min-h-11 items-center rounded-sm">
            <Logo variant="lockup" height={24} />
          </Link>
          <div className="flex items-center gap-2">
            <SoundButton testId="SH-02.sound" />
            {/* 36 px drawn like Button sm, plus a ::before hit extension to 44 px inside the 48 / 56 px header
                (accessibility.md §5, w5-r3-design-pre §12.1 ⑥). The same rule as Button sm (w5-r4-design-pre §3.3): 4 px
                past the visible border box. The ::before is laid out from the padding box, inside this link's 1 px border,
                so the extension is 5 px: 34 + 10 = 44. FS-RPL-6: H-01 offers both host and join. */}
            <Link
              to="/app"
              className="relative inline-flex min-h-9 items-center rounded-md border border-border-strong px-3 text-small font-semibold text-foreground before:absolute before:inset-x-0 before:-inset-y-1.25"
              data-testid="SH-02.topFriends"
            >
              {t('replay.end.friends')}
            </Link>
          </div>
        </div>
      </header>
      <main className="motion-fade-in mx-auto flex w-full max-w-app flex-1 flex-col gap-4 px-4 py-6 md:px-6">
        {ready === null ? (
          <div className="flex flex-col gap-4" aria-busy="true" data-testid="SH-02.loading">
            <Skeleton className="h-6 w-48" />
            <Skeleton className="aspect-video w-full" />
          </div>
        ) : ready.ok ? (
          <BigBlindProvider bigBlind={ready.record.table.bb}>
            <SharedReplay key={ready.record.id} record={ready.record} frames={ready.frames} />
          </BigBlindProvider>
        ) : (
          <LinkErrorScreen code={ready.code} />
        )}
      </main>
    </div>
  );
}
