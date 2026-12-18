// Room notices that read as chat system lines (ui-spec 0.4): N-BLINDS-NEXT (also a table toast), N-SETTINGS (live odds
// on/off, bot chatter on/off) and N-BOT-NEXT-HAND (a bot joins / leaves / changes from the next hand). Their params
// come over the wire (H.NOTICE p — session validated the envelope, not this record), so each field is type-checked
// here and a notice with unusable params gives no line rather than "{sb}" or "undefined".
// `name` is the seat's name as it was when the notice arrived (3-3 AC-21: chat/chat-memory pins it from the client's
// subscription, so the line survives the bot leaving); null = unknown -> no N-BOT-NEXT-HAND line.
import type { Lang } from '@checky/engine/protocol';
import type { ClientNotice } from '@/session';
import type { TFunction } from '../i18n/useT';
import { formatChips } from '../table/format';

export const CHAT_NOTICE_CODES = ['N-BLINDS-NEXT', 'N-SETTINGS', 'N-BOT-NEXT-HAND'] as const;

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function noticeLine(n: ClientNotice, name: string | null, t: TFunction, lang: Lang): string | null {
  const p = n.p;
  switch (n.code) {
    case 'N-BLINDS-NEXT':
      return num(p.sb) && num(p.bb) ? t('notice.N-BLINDS-NEXT', { sb: formatChips(p.sb, lang), bb: formatChips(p.bb, lang) }) : null;
    case 'N-SETTINGS':
      if (p.liveEquity === true) return t('notice.N-SETTINGS');
      if (p.liveEquity === false) return t('notice.N-SETTINGS.liveOff');
      if (p.botChatter === false) return t('notice.N-SETTINGS.chatterOff');
      if (p.botChatter === true) return t('notice.N-SETTINGS.chatterOn');
      return null;
    case 'N-BOT-NEXT-HAND': {
      if (!num(p.seat) || name === null) return null;
      if (p.change === 'remove') return t('notice.N-BOT-NEXT-HAND.remove', { name });
      if (p.change === 'update') return t('notice.N-BOT-NEXT-HAND.update', { name });
      return t('notice.N-BOT-NEXT-HAND', { name });
    }
    default:
      return null;
  }
}
