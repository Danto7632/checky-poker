// BotSpeechBubble (components.md 4.4): a bot's line next to its seat, on the felt side — at most 220 wide and two lines
// (ellipsis), --ink-850 with a 1 px --accent-line border. Shown by bots/useBotSpeech for 4 s or until the next action.
// Plain text only (`<img src=x onerror=alert(1)>` shows as those characters), `lang` = the room's language (the bot
// speaks the room language, not necessarily mine). M-SPEECH: grows in from 96 %, and a silent copy fades out when it
// goes, whichever of the two ended it; under reduced motion both are fades only.
// Not a live region: in friend rooms the chat log reads the same line; the bubble is the visual copy.
import { useLayoutEffect, useRef } from 'react';
import { clsx } from 'clsx';
import type { Lang } from '@checky/engine/protocol';
import { fadeOutCopy } from '../ui/motion';

export function BotSpeechBubble({ text, lang, below, seat }: { text: string; lang: Lang; below: boolean; seat: number }) {
  const bubble = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const el = bubble.current;
    return () => fadeOutCopy(el);
  }, []);
  return (
    <p
      ref={bubble}
      lang={lang}
      data-motion="scale"
      className={clsx(
        'motion-speech pointer-events-none absolute left-1/2 z-(--z-bet) line-clamp-2 w-max max-w-55 -translate-x-1/2 rounded-md border border-primary-line bg-raised px-2 py-1 text-small break-words text-foreground shadow-e1',
        below ? 'top-full mt-1' : 'bottom-full mb-1',
      )}
      data-testid={`T-01.speech${seat}`}
    >
      {text}
    </p>
  );
}
