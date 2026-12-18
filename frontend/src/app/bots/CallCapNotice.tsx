// CallCapNotice (components.md 6, ui-spec T-05 / 0.4; US22 AC4, FS-BOT-3·4, DV10) — the host's (or practice player's)
// banners under the HUD about their own AI bill. A guest never gets them (notices.v1 `to: local` — and no decider).
//   >= 80 % of the cap used   warn      "{n} of {cap} AI calls used in this room."
//   cap reached (N-LLM-CAP)   warn      "AI call limit reached ({cap}). Bots now use house rules." + "Raise limit to
//                                       {cap×2}" -> decider.setCap(cap × 2); the banner goes once usage is under the cap
//   a key failed (N-LLM-KEY)  critical  "{provider} rejected your key, so {name} now uses house rules…" + "Open AI keys"
//                                       (the K-01 sheet over the table); gone once opened
// The notices come from snapshot.notices only (the session bridge puts the decider's events there, PH-14); usage comes
// from the decider. The bot's name in the key sentence is pinned when the notice first shows (a bot that left later
// keeps its name — same rule as AC-21's chat lines).
import { useRef, useState } from 'react';
import type { PlayerView, ProviderId } from '@checky/engine/protocol';
import type { BotDecider, ClientNotice } from '@/session';
import { useI18n } from '../i18n/useT';
import { Banner } from '../ui/Banner';
import { Button } from '../ui/Button';
import { nearCap, useDeciderUsage } from './useDeciderUsage';

const PROVIDERS: readonly ProviderId[] = ['openai', 'anthropic', 'gemini', 'local'];
const keyOf = (n: ClientNotice) => `${n.code}@${n.atMs}`;

export interface CallCapNoticeProps {
  decider: BotDecider | null;
  notices: readonly ClientNotice[];
  view: PlayerView;
  onOpenKeys: () => void;
}

export function CallCapNotice({ decider, notices, view, onOpenKeys }: CallCapNoticeProps) {
  const { t, lang } = useI18n();
  const usage = useDeciderUsage(decider);
  const names = useRef(new Map<string, string>());
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const n = (v: number) => new Intl.NumberFormat(lang).format(v);

  const capNotice = [...notices].reverse().find((x) => x.code === 'N-LLM-CAP');
  const capped = usage !== null && usage.calls >= usage.cap;
  const keyNotice = [...notices].reverse().find((x) => x.code === 'N-LLM-KEY' && !opened.has(keyOf(x)));
  let keyLine: string | null = null;
  if (keyNotice !== undefined) {
    const k = keyOf(keyNotice);
    const seat = keyNotice.p.seat;
    if (!names.current.has(k) && typeof seat === 'number') {
      const name = view.seats.find((s) => s.seat === seat)?.occupant?.name;
      if (name !== undefined) names.current.set(k, name);
    }
    const provider = PROVIDERS.find((p) => p === keyNotice.p.provider);
    const name = names.current.get(k);
    keyLine = provider !== undefined && name !== undefined ? t('notice.N-LLM-KEY', { provider: t(`keys.p.${provider}`), name }) : null;
  }

  const banners = [
    keyNotice !== undefined && keyLine !== null ? (
      <Banner
        key="key"
        tone="critical"
        testId="T-05.keyNotice"
        actions={
          <Button
            size="sm"
            onClick={() => {
              setOpened((s) => new Set(s).add(keyOf(keyNotice)));
              onOpenKeys();
            }}
            data-testid="T-05.openKeys"
          >
            {t('keys.open')}
          </Button>
        }
      >
        {keyLine}
      </Banner>
    ) : null,
    usage !== null && capped && capNotice !== undefined ? (
      <Banner
        key="cap"
        tone="warn"
        testId="T-05.capNotice"
        actions={
          <Button size="sm" onClick={() => decider?.setCap(usage.cap * 2)} data-testid="T-05.raiseCap">
            {t('usage.raise', { n: n(usage.cap * 2) })}
          </Button>
        }
      >
        {t('notice.N-LLM-CAP', { cap: n(usage.cap) })}
      </Banner>
    ) : null,
    usage !== null && nearCap(usage) && !(capped && capNotice !== undefined) ? (
      <Banner key="warn" tone="warn" testId="T-05.usageWarn">
        {t('usage.warn', { n: n(usage.calls), cap: n(usage.cap) })}
      </Banner>
    ) : null,
  ].filter((b) => b !== null);
  return banners.length === 0 ? null : <>{banners}</>;
}
