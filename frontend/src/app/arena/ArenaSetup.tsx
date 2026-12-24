// A-01 arena setup (ui-spec A-01; FS-ARENA-1, US47 AC1·AC2, SC3). Bots 2–6 (default 4), then one row per seat — the
// bot's avatar and a Select: "House bot", or "{GPT|Claude|Gemini} · {model}" for every provider with a saved key and
// each of its listed models. Under the rows: the billing/pause note when any AI bot is chosen, or "Add an AI key to
// seat GPT, Claude or Gemini." + the key sheet when no AI choice exists. House bots alone always start (no key
// needed). "Start watching" -> onStart(bots) -> createArenaClient (seatCount = bots.length, session's rule).
// Local is not offered here, in any build (design-pre §11.3): it has no model list and no stored model name (D-33-3
// stores the endpoint only), so a seat could not name what to run; it is seated through AddBotSheet's typed model. So
// a Local-only key is the no-key screen — the sentence names GPT, Claude and Gemini, none of which has a key.
// Shown as a centred card like PR-01 (ui-spec draws A-01 as a sheet over nothing — the route has no screen behind it).
import { useState } from 'react';
import type { BotSpec } from '@checky/engine/protocol';
import { SoundButton } from '../audio/SoundButton';
import { BotAvatar } from '../bots/BotAvatar';
import { botLabel, distinctLabels, keyedProviders, providerName } from '../bots/provider';
import type { AiApi } from '../game-services';
import { useT, type TFunction } from '../i18n/useT';
import { Button } from '../ui/Button';
import { Segmented } from '../ui/Segmented';
import { Select } from '../ui/Select';

const COUNTS = ['2', '3', '4', '5', '6'] as const;
const HOUSE = 'house';

interface Choice {
  value: string;
  label: string;
  spec: (seat: number) => BotSpec;
}

/** Every seat choice: House bot, then provider × model for providers with a key (cloud only — see the header). */
export function seatChoices(ai: AiApi | null, t: TFunction): Choice[] {
  const house: Choice = {
    value: HOUSE,
    label: t('addSeat.house'),
    spec: (seat) => ({ engine: 'rule', style: 'balanced', provider: null, model: null, label: t('bot.houseName', { n: String(seat + 1) }) }),
  };
  if (ai === null) return [house];
  // keyedProviders = the app's one "usable key" rule (D-5); Local then stays out here in any build (header).
  const ai_choices = keyedProviders(ai).filter((p) => p !== 'local').flatMap((p) =>
    ai.models.list(p).map((m) => ({
      value: `${p}|${m.id}`,
      label: `${providerName(p, t)} · ${m.label}`,
      spec: (): BotSpec => ({ engine: 'llm', style: 'balanced', provider: p, model: m.id, label: botLabel(m.label) }),
    })),
  );
  return [house, ...ai_choices];
}

export interface ArenaSetupProps {
  ai: AiApi | null;
  busy: boolean;
  /** The arena could not start (the Worker refused or crashed): one sentence under the button. */
  error: string | null;
  onStart: (bots: BotSpec[]) => void;
  onOpenKeys: () => void;
}

export function ArenaSetup({ ai, busy, error, onStart, onOpenKeys }: ArenaSetupProps) {
  const t = useT();
  const choices = seatChoices(ai, t);
  const [count, setCount] = useState<(typeof COUNTS)[number]>('4');
  const [picks, setPicks] = useState<string[]>(() => Array.from({ length: 6 }, () => HOUSE));
  const n = Number(count);
  const chosen = picks.slice(0, n).map((v) => choices.find((c) => c.value === v) ?? choices[0]!);
  const anyAi = chosen.some((c) => c.value !== HOUSE);
  // No AI choice at all (no key, or a Local key only): the add-a-key line, as PR-01 does (design-pre §11.3).
  const noKey = choices.length === 1;
  return (
    <main className="motion-fade-in flex min-h-dvh items-start justify-center bg-background px-4 py-8 md:items-center">
      <section aria-labelledby="A-01-title" className="flex w-full max-w-gate flex-col gap-5 rounded-lg bg-surface p-6 shadow-e2" data-testid="A-01.card">
        <div className="flex items-center justify-between gap-2">
          <h1 id="A-01-title" className="text-title font-semibold">
            {t('arena.title')}
          </h1>
          <SoundButton testId="A-01.sound" />
        </div>
        <p className="text-body text-muted-foreground">{t('arena.sub')}</p>
        <Segmented label={t('arena.count')} options={COUNTS.map((c) => ({ value: c, label: c, testId: `A-01.count${c}` }))} value={count} onChange={setCount} />
        <ul className="flex flex-col gap-3" data-testid="A-01.seats">
          {chosen.map((c, i) => (
            <li key={i} className="flex items-end gap-3">
              <BotAvatar seat={i} size={40} engine={c.value === HOUSE ? 'rule' : 'llm'} provider={c.value === HOUSE ? null : (c.spec(i).provider ?? null)} className="mb-0.5" />
              <Select
                className="min-w-0 flex-1"
                label={t('arena.seat', { n: String(i + 1) })}
                value={c.value}
                options={choices.map((x) => ({ value: x.value, label: x.label }))}
                onChange={(v) => setPicks((p) => p.map((old, j) => (j === i ? v : old)))}
                testId={`A-01.seat${i}`}
              />
            </li>
          ))}
        </ul>
        {anyAi ? <p className="text-small text-muted-foreground" data-testid="A-01.aiNote">{t('arena.aiNote')}</p> : null}
        {noKey ? (
          <div className="flex flex-col items-start gap-1" data-testid="A-01.noKey">
            <p className="text-small text-muted-foreground">{t('arena.noKey')}</p>
            <Button variant="link" onClick={onOpenKeys} data-testid="A-01.addKey">
              {t('practice.kind.ai.noKey')}
            </Button>
          </div>
        ) : null}
        <Button variant="primary" size="lg" loading={busy} onClick={() => onStart(distinctLabels(chosen.map((c, i) => c.spec(i))))} data-testid="A-01.start">
          {t('arena.cta')}
        </Button>
        {error !== null ? (
          <p role="alert" className="text-small text-critical" data-testid="A-01.error">
            {error}
          </p>
        ) : null}
      </section>
    </main>
  );
}
