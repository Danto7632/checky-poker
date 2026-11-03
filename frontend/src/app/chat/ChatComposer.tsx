// Chat input (components.md section 4, ui-spec T-03, US25 AC1/AC2, contract ack_rules.G.CHAT PH-09). One line, at most
// DV12 (200) code points, a counter from 180, Enter or Send sends — not while an IME is composing (ja: the Enter that
// confirms a conversion; isComposing / keyCode 229, as BetSizer does).
// No optimistic line: the text goes out, and the list shows it only when H.CHAT comes back (ChatPanel). The Ack decides
// the input:
//   {ok:true}                 H.ACK — clear the input
//   E-CHAT-RATE               "Wait a moment…" for 1.5 s, text kept
//   E-CHAT-TOO-LONG           "Messages can be up to 200 characters.", text kept (also checked here before sending)
//   E-CHAT-BLOCKED            the input goes away, "You can't send messages in this room." stays
//   E-ACT-STALE (2 s silence) nothing shown, the text is kept so the user can send again — no automatic resend
// While the host is lost the input is disabled and says "Chat is paused while the host reconnects."
// Nothing here touches storage (people's chat is memory only, US25 AC4).
import { useEffect, useId, useState, type FormEvent, type KeyboardEvent } from 'react';
import type { Ack } from '@/session';
import { defaults } from '@/config';
import { useT, type MessageKey } from '../i18n/useT';
import { Button } from '../ui/Button';

const RATE_SHOWN_MS = 1500;
const COUNTER_FROM = 180;

type Problem = null | 'rate' | 'long' | 'blocked';
const PROBLEM_KEY: Record<Exclude<Problem, null>, MessageKey> = { rate: 'chat.err.rate', long: 'chat.err.long', blocked: 'chat.err.blocked' };

export function ChatComposer({ onSend, paused }: { onSend: (text: string) => Promise<Ack>; paused: boolean }) {
  const t = useT();
  const [text, setText] = useState('');
  const [problem, setProblem] = useState<Problem>(null);
  const [sending, setSending] = useState(false);
  const errorId = useId();
  const max = defaults.DV12.maxLen;
  const length = [...text].length;
  useEffect(() => {
    if (problem !== 'rate') return undefined;
    const id = setTimeout(() => setProblem(null), RATE_SHOWN_MS);
    return () => clearTimeout(id);
  }, [problem]);

  const send = (e?: FormEvent) => {
    e?.preventDefault();
    if (paused || sending || text.trim() === '' || problem === 'blocked') return;
    if (length > max) return setProblem('long');
    setSending(true);
    void onSend(text)
      .then((ack) => {
        if (ack.ok) {
          setText('');
          setProblem(null);
        } else if (ack.code === 'E-CHAT-RATE') setProblem('rate');
        else if (ack.code === 'E-CHAT-TOO-LONG') setProblem('long');
        else if (ack.code === 'E-CHAT-BLOCKED') setProblem('blocked');
        // E-ACT-STALE and anything else: silent, the text stays.
      })
      .finally(() => setSending(false));
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && (e.nativeEvent.isComposing || e.keyCode === 229)) e.preventDefault();
  };

  if (problem === 'blocked') {
    return <p className="border-t border-border px-4 py-3 text-small text-muted-foreground" data-testid="T-03.blocked">{t('chat.err.blocked')}</p>;
  }
  return (
    <form onSubmit={send} className="flex flex-col gap-1 border-t border-border px-3 py-2" data-testid="T-03.composer">
      <div className="flex items-center gap-2">
        <input
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            if (problem === 'long') setProblem(null);
          }}
          onKeyDown={onKeyDown}
          disabled={paused}
          aria-label={t('chat.placeholder')}
          placeholder={t(paused ? 'hostLost.chatPaused' : 'chat.placeholder')}
          aria-invalid={problem === 'long' ? true : undefined}
          aria-describedby={problem !== null ? errorId : undefined}
          enterKeyHint="send"
          className="h-11 min-w-0 flex-1 rounded-md border border-border-strong bg-input px-3 text-body text-foreground placeholder:text-muted-foreground disabled:opacity-60"
          data-testid="T-03.input"
        />
        <Button type="submit" size="sm" disabled={paused || text.trim() === ''} loading={sending} data-testid="T-03.send">
          {t('chat.send')}
        </Button>
      </div>
      <div className="flex justify-between gap-2">
        <p id={errorId} className="text-small text-critical" aria-live="polite" data-testid="T-03.error">
          {problem !== null ? t(PROBLEM_KEY[problem]) : ''}
        </p>
        {length >= COUNTER_FROM ? (
          <span aria-hidden="true" className={length > max ? 'num text-small text-critical' : 'num text-small text-warn'} data-testid="T-03.counter">
            {length}/{max}
          </span>
        ) : null}
      </div>
    </form>
  );
}
