// The >= 1024 side panel (components.md 4.1, ui-spec T-01 layout A): friend rooms have two tabs, "Table talk" (chat)
// and "Bot thoughts" (the RevealPanel, or "Bots reveal their cards and thoughts after each hand." until one comes);
// practice has no chat UI (1-3), so it shows Bot thoughts alone under its heading. The tab is controlled by the reveal
// state (it switches to Bot thoughts when a hand's reveal arrives — reveal/useReveal); a reveal that arrived while the
// user was typing only puts a pulsing dot on the tab. The dot is decorative; the tab's name says the same thing
// ("Bot thoughts, 2 new" — table.thoughts.openNew), so the news is not visual only (WCAG 1.3.1, R2 review m-2).
// Radix Tabs: role=tablist / tab / tabpanel, arrow keys between tabs.
// Table talk stays mounted while Bot thoughts is shown (forceMount, R2 review M-1): a reveal switches tabs after every
// hand with bots, and unmounting the chat each time reset its scroll and "New messages" state. The inactive chat is
// `invisible` (visibility: hidden — out of the accessibility tree, not focusable, no clicks) and absolutely placed over
// the thoughts box rather than display: none, so it keeps its layout and its scroll position, and still follows new
// lines at the bottom while hidden.
import type { ReactNode } from 'react';
import * as Tabs from '@radix-ui/react-tabs';
import { useI18n, useT } from '../i18n/useT';
import type { SideTab } from '../reveal/useReveal';

const TAB = 'relative min-h-11 flex-1 border-b-2 border-transparent px-3 text-small font-semibold text-muted-foreground hover:text-foreground data-[state=active]:border-foreground data-[state=active]:text-foreground';

export interface SidePanelProps {
  /** Friend room: the ChatPanel. null = practice (Bot thoughts only). */
  chat: ReactNode;
  thoughts: ReactNode;
  tab: SideTab;
  onTab: (tab: SideTab) => void;
  /** Bots in a reveal not looked at yet (input protection kept the tab): 0 = none. */
  fresh: number;
}

export function SidePanel({ chat, thoughts, tab, onTab, fresh }: SidePanelProps) {
  const { t, lang } = useI18n();
  if (chat === null) {
    return (
      <section aria-labelledby="T-02-side-title" className="flex min-h-0 flex-1 flex-col" data-testid="T-02.side">
        <h2 id="T-02-side-title" className="border-b border-border px-4 py-3 text-small font-semibold">
          {t('chat.thoughtsTab')}
        </h2>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">{thoughts}</div>
      </section>
    );
  }
  return (
    <Tabs.Root value={tab} onValueChange={(v) => onTab(v === 'thoughts' ? 'thoughts' : 'chat')} className="flex min-h-0 flex-1 flex-col" data-testid="T-02.side">
      <Tabs.List aria-label={t('chat.tab')} className="flex border-b border-border">
        <Tabs.Trigger value="chat" className={TAB} data-testid="T-03.tab">
          {t('chat.tab')}
        </Tabs.Trigger>
        <Tabs.Trigger value="thoughts" className={TAB} aria-label={fresh > 0 ? t('table.thoughts.openNew', { n: new Intl.NumberFormat(lang).format(fresh) }) : undefined} data-testid="T-02.tab">
          {t('chat.thoughtsTab')}
          {fresh > 0 ? <span aria-hidden="true" className="motion-pulse-once absolute top-2 right-2 size-2 rounded-pill bg-primary" data-testid="T-02.tabBadge" /> : null}
        </Tabs.Trigger>
      </Tabs.List>
      <div className="relative flex min-h-0 flex-1 flex-col">
        <Tabs.Content value="chat" forceMount className="flex min-h-0 flex-1 flex-col data-[state=inactive]:invisible data-[state=inactive]:absolute data-[state=inactive]:inset-0">
          {chat}
        </Tabs.Content>
        <Tabs.Content value="thoughts" className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          {thoughts}
        </Tabs.Content>
      </div>
    </Tabs.Root>
  );
}

/** The Bot thoughts content: the panel, or the empty sentence until a hand with bots ends (T-03 empty row). */
export function ThoughtsEmpty() {
  const t = useT();
  return (
    <p className="text-small text-muted-foreground" data-testid="T-02.thoughtsEmpty">
      {t('chat.thoughtsEmpty')}
    </p>
  );
}
