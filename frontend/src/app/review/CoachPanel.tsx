// CoachPanel (components.md 8, ui-spec V-02 / SH-02, SS22, US34): an AI explanation of the recording seat's decisions,
// on request, with the user's own key. The numbers above it never depend on it (SC3).
// State machine:
//   no usable provider -> "Add an AI key to get explanations." link -> K-01 sheet (3-3 KeysSheet, lazy chunk); after a
//                         key is saved and tested the sheet closes, the panel shows "Explain with {provider}" and focus
//                         goes to that button (the link that opened the sheet is gone — design-pre §4, R2-L17 §11.2).
//                         No call is made by itself: an LLM call costs the user money, so it is one explicit press.
//   idle               -> "Explain with {provider}" (provider = bots/provider.firstAiChoice: the first keyed provider,
//                         Local excluded in every build, its default model — D-43-9, w5-r3-design-pre §4)
//   loading            -> three skeleton lines
//   ok                 -> one plain-text paragraph per decision; any filtered sentence -> the info line E-COACH-FILTERED;
//                         the result is saved once (onCoached -> V-02 hands.attachCoaching) and reopening shows it with
//                         no call (US34 AC5). A long hand (R3-L6, w5-r3-design-pre §12.4): one request covers at most
//                         the first decisions in hand order, so the info line coach.capped "…only the first {n}
//                         decisions" comes first, above the filtered line — see coveredDecisions()
//   hiddenAll / E-COACH-MOSTLY-FILTERED -> "…didn't match the numbers… Try again." (nothing saved)
//   E-LLM-* / a rejection -> "Couldn't get an explanation from {provider}…" + Try again; E-LLM-NO-KEY -> the key link
// A stored coaching shows at once whatever its language, wrapped in lang={coaching.lang} so a reader uses the right
// voice (WCAG 3.1.2, design-pre §7.5), with Try again to ask anew. Model text is a text node only — never HTML.
import { useCallback, useEffect, useRef, useState, type ComponentType } from 'react';
import type { CoachLimit } from '@/ai';
import type { HandCoaching } from '@/storage';
import type { HandRecordV1 } from '@checky/engine/record';
import { firstAiChoice, providerName, type AiChoice } from '../bots/provider';
import { useI18n } from '../i18n/useT';
import { decisionText, streetLabel } from '../reveal/format';
import { useChipFormat } from '../table/chips';
import type { KeysSheetProps } from '../settings/KeysSection';
import { loadKeysCards } from '../settings/load';
import { Banner } from '../ui/Banner';
import { Button } from '../ui/Button';
import { formatInt } from '../table/format';
import { Skeleton } from '../ui/Skeleton';
import { myDecisions } from './record';
import type { CoachItem, ReviewServices } from './services';

type Phase =
  | { kind: 'idle' }
  | { kind: 'loading'; provider: AiChoice['provider'] }
  // limited: the answer's own CoachLimit, null when the answer said it covered everything asked, undefined for a
  // coaching read from storage (the stored shape, A-STO HandCoaching, has no such field)
  | { kind: 'ok'; coaching: HandCoaching; limited?: CoachLimit | null }
  | { kind: 'mostly' }
  | { kind: 'fail'; provider: AiChoice['provider'] };

export interface CoachPanelProps {
  record: HandRecordV1;
  /** null while the review services load. */
  services: ReviewServices | null;
  /** SH-02: Hero's decisions only. */
  focus?: number[] | undefined;
  /** SH-02 "Get an AI verdict": ask once on mount when a key is there (the press was the request). */
  autoRequest?: boolean;
  /** Called once per successful explanation (V-02 stores it). */
  onCoached?: ((c: HandCoaching) => void) | undefined;
  screen: 'V-02' | 'SH-02';
}

function Items({ record, items, lang }: { record: HandRecordV1; items: readonly CoachItem[]; lang: string }) {
  const { t, lang: ui } = useI18n();
  const chips = useChipFormat();
  return (
    <ol className="flex flex-col gap-3" lang={lang}>
      {items.map((item) => {
        const a = record.actions[item.actionIndex];
        return (
          <li key={item.actionIndex} className="flex flex-col gap-1">
            {a !== undefined ? (
              <p className="num text-micro text-muted-foreground" lang={ui}>
                {streetLabel(a.street, t)} · {decisionText(a.type, a.to, t, chips)}
              </p>
            ) : null}
            <p className="text-small break-words whitespace-pre-wrap text-foreground">{item.text}</p>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * How many of the asked decisions (the first ones in hand order) the explanation covers, when that is fewer than were
 * asked; null when it covers them all. coach() caps one request at its first 40 decisions, or fewer when the hand's
 * log is long (Stephen RC3-D3) — and then says so in `limited`, which is exact. A stored coaching does not keep it, so
 * on reopening the count comes from the record (§12.4 "computed from the record"): the decisions up to the last one
 * the stored text explains. The app never writes the cap itself.
 */
// ponytail: a stored answer whose model skipped the LAST decision(s) of a short hand reopens with this line too
// (counted short); keep `limited` in HandCoaching (a contract change, A-STO-COACH) if that is ever reported.
export function coveredDecisions(record: HandRecordV1, focus: readonly number[] | undefined, items: readonly CoachItem[], limited: CoachLimit | null | undefined): number | null {
  if (limited !== undefined) return limited === null || limited.covered >= limited.total ? null : limited.covered;
  const asked = [...new Set(focus ?? myDecisions(record).map((a) => a.i))].sort((a, b) => a - b);
  if (items.length === 0) return null;
  const last = Math.max(...items.map((i) => i.actionIndex));
  const covered = asked.filter((i) => i <= last).length;
  return covered < asked.length ? covered : null;
}

export function CoachPanel({ record, services, focus, autoRequest = false, onCoached, screen }: CoachPanelProps) {
  const { t, lang } = useI18n();
  // Bumped after the K-01 sheet saved a key: the re-render reads keys.list() again (synchronous and cheap).
  const [, setKeysVersion] = useState(0);
  const [phase, setPhase] = useState<Phase>(() => (record.coaching !== null ? { kind: 'ok', coaching: record.coaching } : { kind: 'idle' }));
  const [Sheet, setSheet] = useState<ComponentType<KeysSheetProps> | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [focusCta, setFocusCta] = useState(false);
  const cta = useRef<HTMLButtonElement>(null);
  const asked = useRef(false);
  const choice = services === null ? null : firstAiChoice(services.ai);

  const request = useCallback(() => {
    if (services === null || choice === null) return;
    const { provider, model } = choice;
    setPhase({ kind: 'loading', provider });
    services.coach(record, { provider, model, lang, ...(focus !== undefined ? { focus } : {}) }).then(
      (r) => {
        if ('code' in r) {
          if (r.code === 'E-LLM-NO-KEY') setPhase({ kind: 'idle' });
          else setPhase(r.code === 'E-COACH-MOSTLY-FILTERED' ? { kind: 'mostly' } : { kind: 'fail', provider });
          return;
        }
        if (r.hiddenAll) return setPhase({ kind: 'mostly' });
        const coaching: HandCoaching = { lang, provider, model, createdAt: new Date().toISOString(), items: r.items.map((i) => ({ actionIndex: i.actionIndex, text: i.text, filtered: i.filtered })) };
        setPhase({ kind: 'ok', coaching, limited: r.limited ?? null });
        onCoached?.(coaching);
      },
      () => setPhase({ kind: 'fail', provider }),
    );
  }, [services, choice, record, lang, focus, onCoached]);

  useEffect(() => {
    if (!autoRequest || asked.current || services === null || choice === null || phase.kind !== 'idle') return;
    asked.current = true;
    request();
  }, [autoRequest, services, choice, phase.kind, request]);

  // After the sheet saved a key and closed: focus the button that took the link's place (after Radix gave focus back).
  useEffect(() => {
    if (!focusCta || sheetOpen) return undefined;
    const id = setTimeout(() => {
      cta.current?.focus();
      setFocusCta(false);
    }, 0);
    return () => clearTimeout(id);
  }, [focusCta, sheetOpen]);

  const openKeys = () => {
    setSheetOpen(true);
    if (Sheet === null) void loadKeysCards().then((m) => setSheet(() => m.KeysSheet), () => setSheetOpen(false));
  };

  const name = (p: AiChoice['provider']) => providerName(p, t);
  const retry = (
    <Button size="sm" onClick={request} disabled={choice === null} data-testid={`${screen}.coachRetry`}>
      {t('coach.retry')}
    </Button>
  );
  let body;
  if (services === null) body = <Skeleton className="h-11 w-48" />;
  else if (phase.kind === 'loading') {
    body = (
      <div className="flex flex-col gap-2" aria-busy="true" data-testid={`${screen}.coachLoading`}>
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-2/3" />
      </div>
    );
  } else if (phase.kind === 'ok') {
    const covered = coveredDecisions(record, focus, phase.coaching.items, phase.limited);
    body = (
      <>
        {covered !== null ? (
          <Banner tone="info" testId={`${screen}.coachCapped`}>
            {t('coach.capped', { n: formatInt(covered, lang) })}
          </Banner>
        ) : null}
        {phase.coaching.items.some((i) => i.filtered > 0) ? (
          <Banner tone="info" testId={`${screen}.coachFiltered`}>
            {t('err.E-COACH-FILTERED')}
          </Banner>
        ) : null}
        <div data-testid={`${screen}.coachItems`}>
          <Items record={record} items={phase.coaching.items} lang={phase.coaching.lang} />
        </div>
        <div>{retry}</div>
      </>
    );
  } else if (phase.kind === 'mostly') {
    body = (
      <Banner tone="warn" testId={`${screen}.coachMostly`} actions={retry}>
        {t('err.E-COACH-MOSTLY-FILTERED')}
      </Banner>
    );
  } else if (phase.kind === 'fail') {
    body = (
      <Banner tone="warn" testId={`${screen}.coachFail`} actions={retry}>
        {t('coach.fail', { provider: name(phase.provider) })}
      </Banner>
    );
  } else if (choice === null) {
    body = (
      <Button variant="link" className="self-start text-left" onClick={openKeys} data-testid={`${screen}.coachNoKey`}>
        {t('coach.noKey')}
      </Button>
    );
  } else {
    body = (
      <Button ref={cta} onClick={request} data-testid={`${screen}.coachCta`}>
        {t('coach.cta', { provider: name(choice.provider) })}
      </Button>
    );
  }
  return (
    <div className="flex flex-col gap-3 border-t border-border pt-3" data-testid={`${screen}.coach`}>
      {body}
      {Sheet !== null && services !== null ? (
        <Sheet
          open={sheetOpen}
          onOpenChange={setSheetOpen}
          ai={services.ai}
          onSaved={() => {
            setSheetOpen(false);
            setKeysVersion((v) => v + 1);
            setFocusCta(true);
          }}
        />
      ) : null}
    </div>
  );
}
