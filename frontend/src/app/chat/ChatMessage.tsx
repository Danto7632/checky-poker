// One chat line (components.md section 4, ui-spec T-03, US25, SS17-AC1). Always plain text: React text nodes only —
// no links made from the text, no HTML (`<img src=x onerror=alert(1)>` shows as those characters). System lines are
// written in the VIEWER's language from the machine code (ChatLine.sys -> chat.sys.<code>, M3A-18); without a code the
// host-side fallback text is shown as it came. A line from a seat I muted folds to one "Muted message" line (my
// screen only, no way to unfold — US25 AC3).
import { clsx } from 'clsx';
import type { ChatLine } from '@checky/engine/protocol';
import { useT } from '../i18n/useT';

export function ChatMessage({ line, muted }: { line: ChatLine; muted: boolean }) {
  const t = useT();
  if (line.kind === 'system') {
    const text = line.sys ? t(`chat.sys.${line.sys.code}`, { name: line.sys.name }) : line.text;
    return <p className="text-small text-muted-foreground">{text}</p>;
  }
  if (muted) return <p className="text-small text-subtle italic">{t('chat.muted')}</p>;
  return (
    <p className={clsx('flex flex-col text-body', line.kind === 'bot' && 'text-muted-foreground')}>
      <span className="text-small font-semibold text-foreground">{line.name}</span>
      <span className="break-words whitespace-pre-wrap">{line.text}</span>
    </p>
  );
}
