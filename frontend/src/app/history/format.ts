// Dates and labels for the history list (V-01), the recent-hands strip (H-01) and the review header (V-02). Pure
// functions of a record's ISO time, the current time and the UI language — every word comes from Intl or i18n keys,
// never written into a sentence by hand (design-handoff §5).
//   group label  today / yesterday from Intl.RelativeTimeFormat(lang, {numeric: 'auto'}) ("Today", 「今日」 — the first
//                letter is upper-cased in en only), otherwise Intl.DateTimeFormat {month: 'short', day: 'numeric'}, plus
//                the year when it is not this year (w5-r3-design-pre §7.5) — local calendar days
//   relative     "5 minutes ago" / 「5分前」 in the largest whole unit (minute, hour, day); tooltip = the absolute time
// Expected (en, now 2026-12-18 15:00 local): 2026-12-18 09:00 -> "Today" · 2026-12-17 23:59 -> "Yesterday" ·
// 2026-12-01 -> "Dec 1" · 2025-12-31 -> "Dec 31, 2025".
import type { Lang, RecordMode } from '@checky/engine/protocol';
import type { HandRecordV1 } from '@checky/engine/record';
import type { MessageKey, TFunction } from '../i18n/useT';
import { formatInt } from '../table/format';

/** history.filter.* doubles as the mode tag (story: reused keys). */
export const MODE_KEY: Record<RecordMode, MessageKey> = {
  practice: 'history.filter.practice',
  friend: 'history.filter.friend',
  arena: 'history.filter.arena',
  shared: 'history.filter.shared',
};

const DAY_MS = 86_400_000;

/** Local calendar day number (days since the epoch in this time zone) — the group key. */
export function localDay(d: Date): number {
  return Math.floor((d.getTime() - d.getTimezoneOffset() * 60_000) / DAY_MS);
}

export function dayGroupLabel(playedAt: string, now: Date, lang: Lang): string {
  const at = new Date(playedAt);
  if (Number.isNaN(at.getTime())) return '';
  const ago = localDay(now) - localDay(at);
  if (ago === 0 || ago === 1) {
    const word = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' }).format(-ago, 'day');
    return lang === 'en' ? word.charAt(0).toUpperCase() + word.slice(1) : word;
  }
  const sameYear = at.getFullYear() === now.getFullYear();
  return new Intl.DateTimeFormat(lang, { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) }).format(at);
}

export function relativeTime(playedAt: string, now: Date, lang: Lang): string {
  const ms = Date.parse(playedAt);
  if (Number.isNaN(ms)) return '';
  const minutes = Math.round((ms - now.getTime()) / 60_000);
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' });
  if (Math.abs(minutes) < 60) return rtf.format(minutes, 'minute');
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 24) return rtf.format(hours, 'hour');
  return rtf.format(Math.round(hours / 24), 'day');
}

/** '' for a time that does not parse (storage refuses an empty playedAt; this keeps a bad import from crashing a row). */
export function absoluteTime(playedAt: string, lang: Lang): string {
  const at = new Date(playedAt);
  return Number.isNaN(at.getTime()) ? '' : new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' }).format(at);
}

/** Items in list order, cut into runs of the same local day (the list is newest first, so runs are contiguous). */
export function groupByDay<T extends { playedAt: string }>(items: readonly T[], now: Date, lang: Lang): { key: number; label: string; items: T[] }[] {
  const out: { key: number; label: string; items: T[] }[] = [];
  for (const item of items) {
    const key = localDay(new Date(item.playedAt));
    const last = out.at(-1);
    if (last !== undefined && last.key === key) last.items.push(item);
    else out.push({ key, label: dayGroupLabel(item.playedAt, now, lang), items: [item] });
  }
  return out;
}

/** V-02 title: "Hand #12 · Practice · Dec 18, 2026, 3:04 PM", or without the number for a shared record (M43-04). */
export function recordHeader(record: Pick<HandRecordV1, 'no' | 'mode' | 'playedAt'>, t: TFunction, lang: Lang): string {
  const mode = t(MODE_KEY[record.mode]);
  const date = absoluteTime(record.playedAt, lang);
  return record.no === null ? t('review.header.noNo', { mode, date }) : t('review.header', { no: formatInt(record.no, lang), mode, date });
}
