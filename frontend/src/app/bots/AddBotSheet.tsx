// AddBotSheet (components.md 6, ui-spec T-04; US24, US29). Seat an AI bot, or change a seated bot:
//   add     Provider (only providers with a usable saved key — provider.ts keyedProviders, the rule the "+" AI item
//           shares; "No key · Add key" opens the K-01 sheet for the others) ·
//           Model (models.list(provider), the default selected, "Other model…" = free input) · Style (Balanced) ·
//           the billing note · "Seat bot" -> addBot(seat, {engine:'llm', provider, model, style, label}).
//           With the defaults it is the third click: "+" -> "AI bot" -> "Seat bot" (US24 AC1).
//   update  the same fields filled from the seated bot -> updateBot(seat, spec) ("{name} changes from the next hand").
//   style   a house bot: Style only -> updateBot(seat, {engine:'rule', … , style}).
// label = the model's picker label (or the typed id), cut to 24 code points (BotSpec.label <= 24; it is also the
// shared-hand bot name). The command's Ack: ok -> close (the seat shows from the next snapshot); E-ROOM-SEATS-FULL ->
// toast "All seats are taken." and close; any other refusal -> close, silent, one diagnostic line (the screen follows
// the next snapshot). The sheet never computes seats: the reducer decides (capacity_rule).
import { useMemo, useState } from 'react';
import type { BotInfo, BotSpec, BotStyle, ProviderId, SeatIndex } from '@checky/engine/protocol';
import { debugLog, flags } from '@/config';
import type { Ack } from '@/session';
import type { AiApi } from '../game-services';
import { useT } from '../i18n/useT';
import { Button } from '../ui/Button';
import { Field } from '../ui/Field';
import { Segmented } from '../ui/Segmented';
import { Select } from '../ui/Select';
import { Sheet } from '../ui/Sheet';
import { showToast } from '../ui/Toast';
import { botLabel, keyedProviders, PROVIDER_ORDER, providerName } from './provider';

export type AddBotMode = { kind: 'add'; seat: SeatIndex | null } | { kind: 'update'; seat: SeatIndex; current: BotInfo } | { kind: 'style'; seat: SeatIndex; current: BotInfo };

const STYLES: readonly BotStyle[] = ['balanced', 'aggressive', 'tight'];
const OTHER = '__other';

export interface AddBotSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: AddBotMode;
  /** The BYOK API; null only while game services load (the style-only mode needs none). */
  ai: AiApi | null;
  onSubmit: (seat: SeatIndex | null, spec: BotSpec) => Promise<Ack>;
  /** "No key · Add key": open the K-01 sheet (this sheet comes back after a saved key). */
  onNeedKey: () => void;
}

function Fields({ mode, ai, onSubmit, onNeedKey, close }: Omit<AddBotSheetProps, 'open' | 'onOpenChange'> & { close: () => void }) {
  const t = useT();
  const current = mode.kind === 'add' ? null : mode.current;
  const keyed = useMemo(() => (ai === null ? [] : keyedProviders(ai)), [ai]);
  const [provider, setProvider] = useState<ProviderId | null>(current?.provider ?? keyed[0] ?? null);
  const options = provider === null || ai === null ? [] : ai.models.list(provider);
  const initialModel = current?.model ?? options.find((m) => m.default)?.id ?? null;
  const [model, setModel] = useState<string>(initialModel !== null && options.some((m) => m.id === initialModel) ? initialModel : OTHER);
  const [typed, setTyped] = useState(initialModel !== null && !options.some((m) => m.id === initialModel) ? initialModel : '');
  const [style, setStyle] = useState<BotStyle>(current?.style ?? 'balanced');
  const [busy, setBusy] = useState(false);
  const missingKey = PROVIDER_ORDER.some((p) => !keyed.includes(p) && (p !== 'local' || flags.FEATURE_LOCAL_LLM));

  const pickProvider = (p: ProviderId) => {
    setProvider(p);
    const def = ai?.models.list(p).find((m) => m.default);
    setModel(def?.id ?? OTHER);
    setTyped('');
  };

  const spec = (): BotSpec | null => {
    if (mode.kind === 'style' && current !== null) return { engine: 'rule', style, provider: null, model: null, label: current.label };
    if (provider === null) return null;
    const id = model === OTHER ? typed.trim() : model;
    if (id === '') return null;
    const label = model === OTHER ? id : (options.find((m) => m.id === id)?.label ?? id);
    return { engine: 'llm', style, provider, model: id, label: botLabel(label) };
  };

  const submit = () => {
    const s = spec();
    if (s === null || busy) return;
    setBusy(true);
    void onSubmit(mode.seat, s).then((ack) => {
      setBusy(false);
      close();
      if (ack.ok) return;
      if (ack.code === 'E-ROOM-SEATS-FULL') showToast(t('err.seatsFull'));
      else debugLog(ack.code, { seat: mode.seat ?? -1 });
    });
  };

  const ready = spec() !== null;
  return (
    <div className="flex flex-col gap-5" data-testid="T-04.sheetBody">
      {mode.kind !== 'style' ? (
        <>
          {keyed.length > 0 && provider !== null ? (
            <Segmented
              label={t('addBot.provider')}
              options={keyed.map((p) => ({ value: p, label: providerName(p, t), testId: `T-04.provider${p[0]!.toUpperCase()}${p.slice(1)}` }))}
              value={provider}
              onChange={pickProvider}
            />
          ) : null}
          {missingKey ? (
            <Button variant="link" className="self-start" onClick={onNeedKey} data-testid="T-04.addKey">
              {t('addBot.noKeyProvider')}
            </Button>
          ) : null}
          {provider !== null ? (
            <>
              <Select
                label={t('addBot.model')}
                value={model}
                options={[...options.map((m) => ({ value: m.id, label: m.label })), { value: OTHER, label: t('addBot.otherModel') }]}
                onChange={setModel}
                testId="T-04.model"
              />
              {model === OTHER ? <Field label={t('addBot.otherModel')} value={typed} onChange={(e) => setTyped(e.target.value)} spellCheck={false} autoCapitalize="off" testId="T-04.otherModel" /> : null}
            </>
          ) : null}
        </>
      ) : null}
      <Segmented label={t('addBot.style')} options={STYLES.map((s) => ({ value: s, label: t(`style.${s}`), testId: `T-04.style${s[0]!.toUpperCase()}${s.slice(1)}` }))} value={style} onChange={setStyle} />
      {mode.kind !== 'style' ? <p className="text-small text-muted-foreground">{t('addBot.note')}</p> : null}
      <Button variant="primary" size="lg" disabled={!ready} loading={busy} onClick={submit} data-testid="T-04.seatBot">
        {t(mode.kind === 'add' ? 'addBot.cta' : mode.kind === 'update' ? 'bot.change' : 'bot.changeStyle')}
      </Button>
    </div>
  );
}

export function AddBotSheet({ open, onOpenChange, mode, ai, onSubmit, onNeedKey }: AddBotSheetProps) {
  const t = useT();
  const title = t(mode.kind === 'add' ? 'addBot.title' : mode.kind === 'update' ? 'bot.change' : 'bot.changeStyle');
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={title} closeLabel={t('common.close')} testId="T-04.sheet">
      {/* Remounted per opening so the fields start from the defaults / the seated bot each time. */}
      {open ? <Fields key={`${mode.kind}:${mode.seat ?? 'any'}`} mode={mode} ai={ai} onSubmit={onSubmit} onNeedKey={onNeedKey} close={() => onOpenChange(false)} /> : null}
    </Sheet>
  );
}
