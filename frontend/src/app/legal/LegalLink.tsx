// Links from the app screens to the static legal pages (routes.v1 legal_rules ⑤, w5-r4-design-pre §1.0 · §1.7):
// G-01 gate.legal · K-01 → privacy#ai · S-02 → privacy#on-device · S-03 → terms and privacy.
//   - A document link (<a href>), not a router Link: /legal/* is outside app_routes, so the router would draw X-01.
//   - A new tab (target=_blank rel=noopener) with the hidden words legal.newTab: a host's tab that left for a static
//     page would end the room after beforeunload, and K-01 would lose the key being typed.
//   - The page in the UI language (ja -> /ja/legal/<page>, anything else -> /legal/<page>; there is no ko page — D31).
//   - The anchor (#ai, #on-device) is a section id on the page, not a secret (legal_rules ④).
import type { ReactNode } from 'react';
import type { Lang } from '@checky/engine/protocol';
import { useI18n } from '../i18n/useT';

export type LegalPage = 'terms' | 'privacy';

export function legalHref(page: LegalPage, lang: Lang, anchor?: string): string {
  return `${lang === 'ja' ? '/ja' : ''}/legal/${page}${anchor === undefined ? '' : `#${anchor}`}`;
}

export function LegalLink({ page, anchor, testId }: { page: LegalPage; anchor?: string; testId?: string }) {
  const { lang, t } = useI18n();
  return (
    <a href={legalHref(page, lang, anchor)} target="_blank" rel="noopener" className="text-info underline underline-offset-2" data-testid={testId}>
      {t(page === 'terms' ? 'legal.link.terms' : 'legal.link.privacy')}
      <span className="sr-only"> {t('legal.newTab')}</span>
    </a>
  );
}

/**
 * A translated sentence with `{name}` placeholders replaced by elements (gate.legal "… agree to the {terms} and … the
 * {privacy}."). The sentence is cut at its placeholders, never assembled from pieces, so each language keeps its own
 * word order (ja puts both links first). A placeholder with no element stays as text, which a test would catch.
 */
export function LinkedText({ template, parts }: { template: string; parts: Readonly<Record<string, ReactNode>> }) {
  const pieces = template.split(/(\{\w+\})/);
  return (
    <>
      {pieces.map((piece, i) => {
        const name = /^\{(\w+)\}$/.exec(piece)?.[1];
        return <span key={i}>{name !== undefined && name in parts ? parts[name] : piece}</span>;
      })}
    </>
  );
}
