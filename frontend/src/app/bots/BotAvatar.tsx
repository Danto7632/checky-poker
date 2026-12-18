// Bot avatar (components.md section 6): a rounded square in the seat colour with the provider's letters (openai "G",
// anthropic "C", gemini "Ge", local "L", a house bot "H", an llm bot without a provider "AI") and, for llm bots, an
// "AI" mini tag at the bottom right. A square (people are circles) lets players tell bots apart without relying on
// colour (WCAG 1.4.1). Decorative: the seat's aria-label and BotBadge carry the words.
import { clsx } from 'clsx';
import type { BotEngine, ProviderId } from '@checky/engine/protocol';
import { useT } from '../i18n/useT';
import { seatColourIndex } from '../ui/Avatar';
import { botInitial } from './provider';

const SEAT_BG = ['bg-seat-1', 'bg-seat-2', 'bg-seat-3', 'bg-seat-4', 'bg-seat-5', 'bg-seat-6'] as const;
const SIZE = { 48: 'size-12 text-title-sm', 40: 'size-10 text-body', 32: 'size-8 text-small', 20: 'size-5 text-micro' } as const;

export interface BotAvatarProps {
  seat: number;
  size: keyof typeof SIZE;
  /** Defaults to a house bot (the R0-R1 callers pass no spec). */
  engine?: BotEngine;
  provider?: ProviderId | null;
  className?: string;
}

export function BotAvatar({ seat, size, engine = 'rule', provider = null, className }: BotAvatarProps) {
  const t = useT();
  const ai = engine === 'llm';
  return (
    <span
      aria-hidden="true"
      className={clsx('relative inline-flex shrink-0 items-center justify-center rounded-md font-display font-extrabold text-background', SEAT_BG[seatColourIndex(seat, seat)], SIZE[size], className)}
    >
      {botInitial(engine, provider)}
      {/* The 20 px chat avatar is too small for a second label; the chat line's BotBadge says "AI" there. */}
      {ai && size !== 20 ? (
        <span className="absolute -right-1 -bottom-1 rounded-xs border border-border-strong bg-raised px-0.5 text-micro leading-none font-bold text-foreground">{t('bot.badge.aiOnly')}</span>
      ) : null}
    </span>
  );
}
