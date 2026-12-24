// Bot avatar (components.md section 6): a rounded square in the seat colour with one of six faces (BotFace: one per
// seat, so every bot at a table has its own) and, for llm bots, an "AI" mini tag at the bottom left; the bottom right
// corner belongs to the seat's D / SB / BB mark. A square with a face (people are circles with a letter) lets players
// tell bots apart without relying on colour (WCAG 1.4.1). Decorative: the seat's aria-label and BotBadge carry the words.
import { clsx } from 'clsx';
import type { BotEngine } from '@checky/engine/protocol';
import { useT } from '../i18n/useT';
import { seatColourIndex } from '../ui/Avatar';
import { BotFace } from './BotFace';

const SEAT_BG = ['bg-seat-1', 'bg-seat-2', 'bg-seat-3', 'bg-seat-4', 'bg-seat-5', 'bg-seat-6'] as const;
// The corners shrink with it: at 20 px the table's radius would make it a circle, which is how people look.
const SIZE = { 48: 'size-12 rounded-md', 40: 'size-10 rounded-md', 32: 'size-8 rounded-sm', 20: 'size-5 rounded-xs' } as const;

export interface BotAvatarProps {
  seat: number;
  size: keyof typeof SIZE;
  /** Defaults to a house bot (the R0-R1 callers pass no spec). */
  engine?: BotEngine;
  className?: string;
}

export function BotAvatar({ seat, size, engine = 'rule', className }: BotAvatarProps) {
  const t = useT();
  const ai = engine === 'llm';
  const index = seatColourIndex(seat, seat);
  return (
    <span
      aria-hidden="true"
      className={clsx('relative inline-flex shrink-0 text-background', SEAT_BG[index], SIZE[size], className)}
    >
      <BotFace index={index} />
      {/* The 20 px chat avatar is too small for a second label; the chat line's BotBadge says "AI" there. */}
      {ai && size !== 20 ? (
        <span className="absolute -bottom-1 -left-1 rounded-xs border border-border-strong bg-raised px-0.5 text-micro leading-none font-bold text-foreground">{t('bot.badge.aiOnly')}</span>
      ) : null}
    </span>
  );
}
