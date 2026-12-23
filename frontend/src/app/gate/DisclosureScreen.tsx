// G-01 notice before play (SS2, SS3, US1; D31 P3·P4·P5·P1·P2 — w5-r4-design-pre §1.3-§1.5, §1.7). Top to bottom: the
// destination chip (people who arrived from a link see it still works — SS2 rule 5), the Korean sentence when the
// browser lists ko (P4, gate/ko-notice.ts — lang="ko", the UI stays en), five statements (age with the local age of
// majority, the official regions, chips, real money, not gambling), the terms/privacy sentence with its two links
// (new tab — legal/LegalLink.tsx), two buttons, the language switch.
// Any wording change here bumps NOTICE_VERSION (gate/notice.ts) so everyone confirms the new notice once.
import { Ban, Coins, Globe, Smile, UserCheck } from 'lucide-react';
import { useI18n, type MessageKey } from '../i18n/useT';
import { LegalLink, LinkedText } from '../legal/LegalLink';
import { LanguageSwitch } from '../shell/LanguageSwitch';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { GateCard } from './GateCard';
import { browserListsKorean, KO_NOTICE } from './ko-notice';

const DESTINATION: Readonly<Record<string, MessageKey>> = {
  '/join': 'gate.dest.join',
  '/replay': 'gate.dest.replay',
  '/practice': 'gate.dest.practice',
  '/arena': 'gate.dest.arena',
};

const ITEMS = [
  ['gate.item.age', UserCheck],
  ['gate.item.region', Globe],
  ['gate.item.chips', Coins],
  ['gate.item.noMoney', Ban],
  ['gate.item.notGambling', Smile],
] as const;

export function DisclosureScreen({ destination, onAdult, onUnderage }: { destination: string; onAdult: () => void; onUnderage: () => void }) {
  const { t } = useI18n();
  const dest = DESTINATION[destination];
  const korean = browserListsKorean();
  return (
    <GateCard title={t('gate.title')} testId="G-01.card" footer={<LanguageSwitch testId="G-01.language" />}>
      {dest ? (
        <Badge tone="info" caps={false} wrap data-testid="G-01.destination" className="self-start">
          {t(dest)}
        </Badge>
      ) : null}
      {korean ? (
        <p lang="ko" className="text-small text-muted-foreground" data-testid="G-01.koNotice">
          {KO_NOTICE}
        </p>
      ) : null}
      <ul className="flex flex-col gap-4" data-testid="G-01.items">
        {ITEMS.map(([key, Icon]) => (
          <li key={key} className="flex items-start gap-3 text-body">
            <Icon aria-hidden="true" width={20} height={20} className="mt-0.5 shrink-0 text-muted-foreground" />
            <span>{t(key)}</span>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-small text-muted-foreground" data-testid="G-01.legal">
        <LinkedText template={t('gate.legal')} parts={{ terms: <LegalLink page="terms" testId="G-01.terms" />, privacy: <LegalLink page="privacy" testId="G-01.privacy" /> }} />
      </p>
      <div className="flex flex-col gap-2">
        <Button variant="primary" size="lg" onClick={onAdult} data-testid="G-01.ctaAdult" className="w-full">
          {t('gate.cta.adult')}
        </Button>
        <Button variant="secondary" size="lg" onClick={onUnderage} data-testid="G-01.ctaMinor" className="w-full">
          {t('gate.cta.minor')}
        </Button>
      </div>
    </GateCard>
  );
}
