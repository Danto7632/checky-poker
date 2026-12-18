// One chat line (components.md section 4, ui-spec T-03, US25, SS17-AC1). Always plain text: React text nodes only —
// no links made from the text, no HTML (`<img src=x onerror=alert(1)>` shows as those characters). System lines are
// written in the VIEWER's language from the machine code (ChatLine.sys -> chat.sys.<code>, M3A-18); without a code the
// host-side fallback text is shown as it came. A line from a seat I muted folds to one "Muted message" line (my
// screen only, no way to unfold — US25 AC3).
// A bot's line (components 4.2, US26, 3-3 AC-9): its 20 px BotAvatar + name + BotBadge, the text in a bubble
// (--ink-850, 1 px --accent-line) with lang = the room's language (the bot speaks the room language). The text is model
// output and still a text node — no links, no markup (C-AC2, D31 P7). `bot` is the seat's bot as it was when the line
// arrived (chat/chat-memory pins it, so a bot that left keeps its avatar and its "AI · …" badge).
import type { BotInfo, ChatLine, Lang } from '@checky/engine/protocol';
import { BotAvatar } from '../bots/BotAvatar';
import { BotBadge } from '../bots/BotBadge';
import { useT } from '../i18n/useT';

export interface ChatMessageProps {
  line: ChatLine;
  muted: boolean;
  /** Bot lines: the room language and the seat's bot (null when unknown — drawn as a house bot). */
  roomLang?: Lang | undefined;
  bot?: BotInfo | null | undefined;
}

export function ChatMessage({ line, muted, roomLang, bot = null }: ChatMessageProps) {
  const t = useT();
  if (line.kind === 'system') {
    const text = line.sys ? t(`chat.sys.${line.sys.code}`, { name: line.sys.name }) : line.text;
    return <p className="text-small text-muted-foreground">{text}</p>;
  }
  if (muted) return <p className="text-small text-subtle italic">{t('chat.muted')}</p>;
  if (line.kind === 'bot') {
    return (
      <div className="flex items-start gap-2" data-chat-kind="bot">
        <BotAvatar seat={line.seat ?? 0} size={20} engine={bot?.engine ?? 'rule'} provider={bot?.provider ?? null} className="mt-0.5" />
        <div className="flex min-w-0 flex-col gap-1">
          <p className="flex flex-wrap items-center gap-2">
            <span className="text-small font-semibold text-foreground">{line.name}</span>
            <BotBadge engine={bot?.engine ?? 'rule'} provider={bot?.provider ?? null} tip={false} />
          </p>
          <p lang={roomLang} className="self-start rounded-md border border-primary-line bg-raised px-3 py-2 text-body break-words whitespace-pre-wrap">
            {line.text}
          </p>
        </div>
      </div>
    );
  }
  return (
    <p className="flex flex-col text-body">
      <span className="text-small font-semibold text-foreground">{line.name}</span>
      <span className="break-words whitespace-pre-wrap">{line.text}</span>
    </p>
  );
}
