// T-03 table chat (components.md section 4, ui-spec T-03, SS17): the list and the composer. Placed by TableScreen in the
// side panel (>= 1024, 360 wide, "Table talk" — kept mounted while "Bot thoughts" is the tab) or a bottom sheet opened
// from the HUD chat button (< 1024, mounted while open).
// List = the snapshot's chat lines (last 100, memory only) and the room notices that read as system lines
// (room/notice-lines.ts), in arrival order. role="log" + aria-live polite + aria-relevant additions: new lines are read
// as they come. Scroll: it follows new lines while the list is at its bottom; scrolled up, it stays and a "New
// messages" chip jumps back down.
// Both lists are windows (session keeps the last 100 lines and 20 notices), so once full a new entry pushes the oldest
// out and the count stays the same. "Something new arrived" is therefore the newest line id / notice key changing, not
// the length (chat-memory chatNotices keeps notice keys stable while the window moves).
// Names and bots come pinned (`pins`, 3-3 AC-21): the panel never reads them from the current view, because it is not
// always mounted when an entry arrives — chat/chat-memory pins them from the client's own subscription. So "House 1
// leaves after this hand." stays (same text, same node) after House 1 has left, with no "New messages" chip for a
// change that added nothing. "Mute all bots" (`botsMuted`, my screen only) leaves bot lines out of the list.
import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ChatLine, Lang } from '@checky/engine/protocol';
import type { Ack, ClientNotice } from '@/session';
import { useI18n } from '../i18n/useT';
import { noticeLine } from '../room/notice-lines';
import { Button } from '../ui/Button';
import { chatNotices, type ChatPins, type DraftStore } from './chat-memory';
import { ChatComposer } from './ChatComposer';
import { ChatMessage } from './ChatMessage';

const AT_BOTTOM_PX = 24;
// The log is a <div role="log"> of paragraphs: role="log" is not allowed on a list element (axe aria-allowed-role).

export interface ChatPanelProps {
  lines: readonly ChatLine[];
  notices: readonly ClientNotice[];
  /** Names and bots as they were when each entry arrived (chat/chat-memory). */
  pins: ChatPins;
  /** The composer's text and E-CHAT-BLOCKED, kept outside the panel (chat/chat-memory). */
  draft: DraftStore;
  /** The room's language: bot lines are spoken in it (lang attribute). */
  roomLang: Lang | undefined;
  muted: ReadonlySet<number>;
  onSend: (text: string) => Promise<Ack>;
  /** The host is lost: the input is disabled. */
  paused: boolean;
  /** "Mute all bots" (my screen only). */
  botsMuted?: boolean;
}

type Item = { key: string; atMs: number; line: ChatLine } | { key: string; atMs: number; text: string };

export function ChatPanel({ lines, notices, pins, draft, roomLang, muted, onSend, paused, botsMuted = false }: ChatPanelProps) {
  const { t, lang } = useI18n();
  // useId, not a fixed id: at the 1024 boundary the side panel and an open chat sheet can both hold a panel.
  const titleId = useId();
  const { items, newest } = useMemo(() => {
    const fromNotices = chatNotices(notices).flatMap(({ key, notice }) => {
      const text = noticeLine(notice, pins.names.get(key) ?? null, t, lang);
      return text === null ? [] : [{ key, atMs: notice.atMs, text }];
    });
    const shown = botsMuted ? lines.filter((l) => l.kind !== 'bot') : lines;
    const all: Item[] = [...shown.map((line) => ({ key: line.id, atMs: line.atMs, line })), ...fromNotices].sort((a, b) => a.atMs - b.atMs);
    // Session stamps both lists with this device's arrival time, so the sort is arrival order — but a line and a notice
    // from the same millisecond tie and the stable sort puts the line first, so a new entry is not always last: watch
    // the newest of each list instead.
    return { items: all, newest: `${shown.at(-1)?.id ?? ''}|${fromNotices.at(-1)?.key ?? ''}` };
  }, [lines, notices, pins, t, lang, botsMuted]);
  const list = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const [unseen, setUnseen] = useState(false);
  useLayoutEffect(() => {
    const el = list.current;
    if (el === null) return;
    if (atBottom.current) el.scrollTop = el.scrollHeight;
    else setUnseen(true);
  }, [newest]);
  const onScroll = () => {
    const el = list.current;
    if (el === null) return;
    atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight <= AT_BOTTOM_PX;
    if (atBottom.current) setUnseen(false);
  };
  const jump = () => {
    const el = list.current;
    if (el !== null) el.scrollTop = el.scrollHeight;
    atBottom.current = true;
    setUnseen(false);
  };
  return (
    <section aria-labelledby={titleId} className="flex min-h-0 flex-1 flex-col" data-testid="T-03.panel">
      <h2 id={titleId} className="border-b border-border px-4 py-3 text-small font-semibold">
        {t('chat.tab')}
      </h2>
      <div className="relative flex min-h-0 flex-1 flex-col">
        {items.length === 0 ? <p className="px-4 py-3 text-small text-muted-foreground" data-testid="T-03.empty">{t('chat.empty')}</p> : null}
        <div ref={list} onScroll={onScroll} role="log" aria-live="polite" aria-relevant="additions" aria-labelledby={titleId} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-3" data-testid="T-03.log">
          {items.map((it) =>
            'line' in it ? (
              <ChatMessage
                key={it.key}
                line={it.line}
                muted={it.line.seat !== null && muted.has(it.line.seat)}
                roomLang={roomLang}
                bot={pins.bots.get(it.line.id) ?? null}
              />
            ) : (
              <p key={it.key} className="text-small text-muted-foreground">
                {it.text}
              </p>
            ),
          )}
        </div>
        {unseen ? (
          <Button size="sm" className="absolute bottom-2 left-1/2 -translate-x-1/2 shadow-e2" onClick={jump} data-testid="T-03.newMessages">
            {t('chat.newMessages')}
          </Button>
        ) : null}
      </div>
      <ChatComposer onSend={onSend} paused={paused} draft={draft} />
    </section>
  );
}
