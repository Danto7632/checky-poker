// V-02 hand review (ui-spec V-02, FS-HIS-2·3·4·6, US32·33·34). `/history#h=<id>` -> hands.get(id) -> replayFrames once
// -> the replay opens PAUSED on my first decision (design-pre §7.5; else the first action) and the DecisionPanel
// follows the decision the stage shows (it stays on the last one while other seats' actions play).
// States: reading the record -> stage / panel skeletons · unknown id -> review.notFound + Back · no decision of mine
// (arena records, a hand that ended before I acted) -> review.noDecision + the bots' reveal panel instead of the
// DecisionPanel · the numbers and coaching load their own way (DecisionPanel, CoachPanel).
// Layout: >= 1024 two columns (stage, controls, timeline | the decision column); below, one column in the order stage
// -> controls -> decision -> timeline (folded). The order is chosen in JS (useMinWidth) so each piece exists once, and
// the decision column keeps ONE place in the tree across the breakpoint (its wrapper only changes class, `contents`
// below 1024): crossing 1024 (a tablet turned) must not remount CoachPanel, or a coaching on screen — or one still
// being asked — falls back to "Explain with …" and invites a second paid call (Thomas 4-3 m-1, US34 AC5).
// A record shared TO me (mode 'shared') names its decisions as Hero's, like SH-02: the viewer is not Hero (m-2). A
// shared hand where Hero sat but never acted says replay.noDecision ("Hero didn't act…", w5-r4-design-pre §3.6) in the
// place of review.noDecision; one with no Hero at all (an arena hand, me.seat null) says nothing — it has no Hero to
// speak of — and shows only the bots' panel.
// The favourite star: the record carries no favourite flag (it is on the storage row), so it is read from the
// favourites list once. ponytail: a linear walk over favourite pages (50 a page, a handful in practice) — add a
// storage call that returns one row's flag if favourites ever number in the thousands.
// Sharing: "Share" opens SH-01 for my records; a record that was shared to me is never shared again (M17S-19 ①) —
// no button and no sheet.
import { useEffect, useMemo, useState } from 'react';
import { Star } from 'lucide-react';
import { Link } from 'react-router';
import { replayFrames, type HandRecordV1, type ReplayFrame } from '@checky/engine/record';
import type { HandCoaching, HandStore } from '@/storage';
import { MODE_KEY, recordHeader } from '../history/format';
import { formatInt } from '../table/format';
import { useI18n } from '../i18n/useT';
import { outcomesFromRecord } from '../reveal/format';
import { RevealPanel } from '../reveal/RevealPanel';
import { ShareSheet } from '../share/ShareSheet';
import { useServices } from '../shell/ServicesProvider';
import { BigBlindProvider } from '../table/chips';
import { Button } from '../ui/Button';
import { ErrorState } from '../ui/ErrorState';
import { IconButton } from '../ui/IconButton';
import { Skeleton } from '../ui/Skeleton';
import { useMinWidth } from '../ui/useMinWidth';
import { ActionTimeline } from './ActionTimeline';
import { CoachPanel } from './CoachPanel';
import { DecisionPanel } from './DecisionPanel';
import { loadReviewServices } from './load';
import { decisionAt, frameOfAction, myDecisions, noDecisionLine, startFrame } from './record';
import { ReplayControls } from './ReplayControls';
import { ReplayStage } from './ReplayStage';
import type { ReviewServices } from './services';
import { useReplay } from './useReplay';

/** The phone title: "Hand #12 · Practice" (the date stays in the full title from 768 px). */
function shortHeader(record: Parameters<typeof recordHeader>[0], t: Parameters<typeof recordHeader>[1], lang: Parameters<typeof recordHeader>[2]): string {
  const mode = t(MODE_KEY[record.mode]);
  return record.no === null ? mode : t('review.header.short', { no: formatInt(record.no, lang), mode });
}

async function isFavorite(hands: HandStore, id: string): Promise<boolean> {
  let cursor: string | undefined;
  for (;;) {
    const page = await hands.list({ favorite: true, ...(cursor !== undefined ? { cursor } : {}) });
    if (page.items.some((h) => h.id === id)) return true;
    if (page.next === null) return false;
    cursor = page.next;
  }
}

/** The review services, or 'failed' when their chunk did not load (numbers then stay hidden, coaching absent). */
function useReviewServices(): ReviewServices | null | 'failed' {
  const [services, setServices] = useState<ReviewServices | null | 'failed'>(null);
  useEffect(() => {
    let live = true;
    loadReviewServices().then(
      (s) => live && setServices(s),
      () => live && setServices('failed'),
    );
    return () => {
      live = false;
    };
  }, []);
  return services;
}

const failedCompute = () => Promise.reject(new Error('review services did not load'));

function Review({ record, frames }: { record: HandRecordV1; frames: ReplayFrame[] }) {
  const { t, lang } = useI18n();
  const { services: app } = useServices();
  const hands = app.storage.hands;
  const wide = useMinWidth(1024);
  const review = useReviewServices();
  const replay = useReplay(frames, startFrame(record, frames), false);
  const decisions = useMemo(() => myDecisions(record), [record]);
  const [picked, setPicked] = useState(decisions[0] ?? null);
  const here = decisionAt(record, frames[replay.i]);
  const decision = here ?? picked;
  useEffect(() => {
    if (here !== null) setPicked(here);
  }, [here]);
  const [fav, setFav] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    isFavorite(hands, record.id).then(
      (on) => live && setFav(on),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [hands, record.id]);
  const [shareOpen, setShareOpen] = useState(false);
  const openShare = () => setShareOpen(true);
  const toggleFav = () => {
    if (fav === null) return;
    const next = !fav;
    setFav(next);
    hands.setFavorite(record.id, next).catch(() => setFav(!next));
  };
  const onCoached = (c: HandCoaching) => void hands.attachCoaching(record.id, c).catch(() => undefined);

  const services = review === 'failed' ? null : review;
  const shared = record.mode === 'shared';
  const noLine = noDecisionLine(record);
  const reveals = record.botReveals.length > 0 ? <RevealPanel reveals={record.botReveals} outcomes={outcomesFromRecord(record)} handLabel={record.no !== null ? t('reveal.hand', { no: new Intl.NumberFormat(lang).format(record.no) }) : null} /> : null;
  const side = (
    <div className="flex flex-col gap-4">
      {decision !== null ? (
        <DecisionPanel record={record} decision={decision} heading={shared ? 'replay.decision' : 'review.decision'} compute={review === 'failed' ? failedCompute : (services?.computeMetricsAt ?? null)} screen="V-02">
          {review !== 'failed' ? <CoachPanel record={record} services={services} onCoached={onCoached} screen="V-02" /> : null}
        </DecisionPanel>
      ) : noLine !== null ? (
        <p className="text-body text-muted-foreground" data-testid="V-02.noDecision">
          {t(noLine)}
        </p>
      ) : null}
      {reveals}
    </div>
  );
  const stage = <ReplayStage record={record} frame={frames[replay.i]!} />;
  const controls = <ReplayControls replay={replay} screen="V-02" />;
  const timeline = <ActionTimeline record={record} current={frames[replay.i]?.action?.i ?? null} onSelect={(i) => replay.go(frameOfAction(frames, i))} title={t('replay.timeline')} />;
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Link to="/history" className="inline-flex min-h-11 items-center px-1 text-small text-info underline" data-testid="V-02.back">
          {t('review.back')}
        </Link>
        {/* Play comfort 6: below 768 px the title takes its own full-width row under back / star / share, and is short. */}
        <h1 className="num min-w-0 flex-1 text-title-sm font-semibold max-md:order-last max-md:basis-full" data-testid="V-02.header">
          <span className="max-md:hidden">{recordHeader(record, t, lang)}</span>
          <span className="md:hidden" data-testid="V-02.headerShort">
            {shortHeader(record, t, lang)}
          </span>
        </h1>
        <span className="flex-1 md:hidden" />
        {fav !== null ? (
          // An action-named button (the name says what a press does), so no aria-pressed: both read as "Remove from
          // favorites, pressed" (w5-r3-design-pre §12.1 ⑤). The filled star is the non-colour cue.
          <IconButton
            label={t(fav ? 'history.fav.remove' : 'history.fav.add')}
            icon={<Star className={fav ? 'fill-current text-warn' : undefined} />}
            onClick={toggleFav}
            data-testid="V-02.fav"
          />
        ) : null}
        {record.mode !== 'shared' ? (
          <Button size="sm" onClick={openShare} data-testid="V-02.share">
            {t('review.share')}
          </Button>
        ) : null}
      </div>
      {/* Same element types at the same places in both layouts, so stage, controls and the decision column stay mounted
          when the breakpoint flips; only the timeline moves (it is stateless apart from its own open default). */}
      <div className={wide ? 'flex items-start gap-6' : 'flex flex-col gap-4'}>
        <div className={wide ? 'flex min-w-0 flex-1 flex-col gap-4' : 'contents'}>
          {stage}
          {controls}
          {wide ? timeline : null}
        </div>
        <div className={wide ? 'w-(--side-panel-w) shrink-0' : 'contents'}>{side}</div>
        {wide ? null : timeline}
      </div>
      {record.mode !== 'shared' ? <ShareSheet open={shareOpen} onOpenChange={setShareOpen} record={record} /> : null}
    </>
  );
}

/** V-02 for one id: loading, not found, or the review. */
export function ReviewScreen({ id }: { id: string }) {
  const { t } = useI18n();
  const { services } = useServices();
  const [state, setState] = useState<{ id: string; record: HandRecordV1 | null; frames: ReplayFrame[] } | null>(null);
  useEffect(() => {
    let live = true;
    services.storage.hands.get(id).then(
      (record) => {
        if (!live) return;
        let frames: ReplayFrame[] = [];
        try {
          frames = record === null ? [] : replayFrames(record);
        } catch {
          // A stored record the engine cannot replay is unreadable here: treated like a missing one.
        }
        setState({ id, record: frames.length > 0 ? record : null, frames });
      },
      () => live && setState({ id, record: null, frames: [] }),
    );
    return () => {
      live = false;
    };
  }, [services, id]);

  if (state === null || state.id !== id) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true" data-testid="V-02.loading">
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="aspect-video w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }
  if (state.record === null) {
    return (
      <ErrorState
        testId="V-02.notFound"
        title={t('review.notFound')}
        actions={
          <>
            <Link to="/history" className="inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-4 text-body font-semibold text-primary-foreground" data-testid="V-02.notFoundBack">
              {t('review.back')}
            </Link>
            <Link to="/app" className="inline-flex min-h-11 items-center justify-center rounded-md border border-border-strong px-4 text-body font-semibold text-foreground" data-testid="V-02.notFoundHome">
              {t('notFound.cta')}
            </Link>
          </>
        }
      />
    );
  }
  return (
    <BigBlindProvider bigBlind={state.record.table.bb}>
      <Review key={state.record.id} record={state.record} frames={state.frames} />
    </BigBlindProvider>
  );
}
