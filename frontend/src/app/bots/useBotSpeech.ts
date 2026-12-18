// Which bot seats show a speech bubble now (components.md 4.4, ui-spec T-03; US26, M-SPEECH): each bot seat's newest
// ChatLine{kind:'bot'} of THIS hand, for 4 s or until the next action in the hand's log, whichever comes first. A line
// is shown once (its id): a re-render does not bring it back. "Mute all bots" (my screen only) shows none. Bot chatter
// off (room setting) needs nothing here: such lines are never sent.
// The bubble's text is a model's output: it is drawn as a text node by BotSpeechBubble, never as markup (C-AC2).
import { useEffect, useRef, useState } from 'react';
import type { ChatLine, PlayerView } from '@checky/engine/protocol';

const SHOW_MS = 4000;

interface Bubble {
  id: string;
  text: string;
  /** hand.actions.length when the line came: the next action ends it. */
  at: number;
}

export function useBotSpeech(chat: readonly ChatLine[], view: PlayerView | null, muted: boolean): ReadonlyMap<number, string> {
  const handId = view?.hand?.handId ?? null;
  const actions = view?.hand?.actions.length ?? 0;
  const [bubbles, setBubbles] = useState<ReadonlyMap<number, Bubble>>(new Map());
  const seen = useRef(new Set<string>());
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  useEffect(() => {
    const fresh = new Map<number, ChatLine>();
    for (const line of chat) if (line.kind === 'bot' && line.seat !== null && line.handId === handId && handId !== null) fresh.set(line.seat, line);
    const added: [number, Bubble][] = [];
    for (const [seat, line] of fresh) {
      if (seen.current.has(line.id)) continue;
      seen.current.add(line.id);
      added.push([seat, { id: line.id, text: line.text, at: actions }]);
      timers.current.set(
        line.id,
        setTimeout(() => {
          timers.current.delete(line.id);
          setBubbles((m) => new Map([...m].filter(([, b]) => b.id !== line.id)));
        }, SHOW_MS),
      );
    }
    if (added.length > 0) setBubbles((m) => new Map([...m, ...added]));
    // `actions` is read for the new bubbles' start point only; the effect below reacts to it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chat, handId]);

  // The next action ends every bubble that came before it; a new hand ends them all.
  useEffect(() => {
    setBubbles((m) => {
      const kept = [...m].filter(([, b]) => b.at >= actions && handId !== null);
      return kept.length === m.size ? m : new Map(kept);
    });
  }, [actions, handId]);

  useEffect(() => {
    const all = timers.current;
    return () => {
      for (const id of all.values()) clearTimeout(id);
      all.clear();
    };
  }, []);

  const out = new Map<number, string>();
  if (!muted) for (const [seat, b] of bubbles) out.set(seat, b.text);
  return out;
}
