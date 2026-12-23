// S-03 help (ui-spec-settings-landing S-03, US13 AC4, US14 AC4, W2-R7, D26/D29/D32): five sections, ui-spec copy
// verbatim — Is this fair? (others never get your cards; a determined host still could; AI bots' cards can show in the
// host's developer tools) · What happens if the host leaves? (30 s, the hand is cancelled, phones may not ask before
// closing) · Got disconnected? · Is this gambling? · Connection tips (last two sentences: blocked networks are relayed
// through Cloudflare when possible, and cannot be used when that fails too — D32, w5-r3-design-pre §6) — and a sixth,
// Rules and reports (D31 P7, w5-r4-design-pre §1.6): the chat rules, how a host removes a player, the contact email
// (only once the lead has set OPERATOR_CONTACT — kickoff L3, never an invented address; read from @/config, the same
// value the static pages get at build time — lead R4-L13) and the terms / privacy / third-party license links.
// Used in three places: Settings #help (headings h3 under the page's h2), the table's Help sheet (no navigation — a
// guest who left the table route would lose the seat; the legal links open a new tab for the same reason) and
// /help/connect (connect only, as the page's h1).
import { OPERATOR_CONTACT } from '@/config';
import { useI18n, type MessageKey } from '../i18n/useT';
import { LegalLink, LinkedText } from '../legal/LegalLink';

export type HelpTopic = 'fair' | 'host' | 'reconnect' | 'gambling' | 'connect';

const KEYS: Record<HelpTopic, [MessageKey, MessageKey]> = {
  fair: ['help.fair.title', 'help.fair.body'],
  host: ['help.host.title', 'help.host.body'],
  reconnect: ['help.reconnect.title', 'help.reconnect.body'],
  gambling: ['help.gambling.title', 'help.gambling.body'],
  connect: ['help.connect.title', 'help.connect.body'],
};

export const HELP_TOPICS: readonly HelpTopic[] = ['fair', 'host', 'reconnect', 'gambling', 'connect'];

export function HelpTopicBlock({ topic, level = 3 }: { topic: HelpTopic; level?: 1 | 3 }) {
  const { t } = useI18n();
  const Heading = level === 1 ? 'h1' : 'h3';
  return (
    <section id={`help-${topic}`} className="flex flex-col gap-2" data-testid={`S-03.${topic}`}>
      <Heading tabIndex={level === 1 ? -1 : undefined} className={level === 1 ? 'text-title font-semibold' : 'text-title-sm font-semibold'}>
        {t(KEYS[topic][0])}
      </Heading>
      <p className="max-w-prose text-body text-muted-foreground">{t(KEYS[topic][1])}</p>
    </section>
  );
}

/** S-03 sixth section, Rules and reports (P7): chat rules -> removing a player -> contact email -> legal links. */
export function RulesAndReports({ contact = OPERATOR_CONTACT }: { contact?: { readonly email: string | null } }) {
  const { t } = useI18n();
  return (
    <section id="help-contact" className="flex flex-col gap-2" data-testid="S-03.contact">
      <h3 className="text-title-sm font-semibold">{t('help.contact.title')}</h3>
      <p className="max-w-prose text-body text-muted-foreground">{t('legal.chatRules')}</p>
      <p className="max-w-prose text-body text-muted-foreground">{t('help.contact.host')}</p>
      {contact.email !== null ? (
        <p className="max-w-prose text-body text-muted-foreground" data-testid="S-03.contactEmail">
          <LinkedText template={t('legal.contact.email')} parts={{ email: <a href={`mailto:${contact.email}`} className="text-info underline underline-offset-2">{contact.email}</a> }} />
        </p>
      ) : null}
      <p className="flex flex-wrap gap-x-4 text-body">
        <LegalLink page="terms" testId="S-03.terms" />
        <LegalLink page="privacy" testId="S-03.privacy" />
        <LegalLink page="licenses" testId="S-03.licenses" />
      </p>
    </section>
  );
}

export function HelpSection() {
  return (
    <div className="flex flex-col gap-6" data-testid="S-03.sections">
      {HELP_TOPICS.map((topic) => (
        <HelpTopicBlock key={topic} topic={topic} />
      ))}
      <RulesAndReports />
    </div>
  );
}
