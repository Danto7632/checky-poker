// S-03 help (ui-spec-settings-landing S-03, US13 AC4, US14 AC4, W2-R7, D26/D29): five sections, ui-spec copy verbatim —
// Is this fair? (others never get your cards; a determined host still could; AI bots' cards can show in the host's
// developer tools) · What happens if the host leaves? (30 s, the hand is cancelled, phones may not ask before
// closing) · Got disconnected? · Is this gambling? · Connection tips (last sentence: networks that block direct
// connections cannot be used — no relay servers of our own).
// Used in three places: Settings #help (headings h3 under the page's h2), the table's Help sheet (no navigation — a
// guest who left the table route would lose the seat) and /help/connect (connect only, as the page's h1).
import { useI18n, type MessageKey } from '../i18n/useT';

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

export function HelpSection() {
  return (
    <div className="flex flex-col gap-6" data-testid="S-03.sections">
      {HELP_TOPICS.map((topic) => (
        <HelpTopicBlock key={topic} topic={topic} />
      ))}
    </div>
  );
}
