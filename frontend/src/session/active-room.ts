// A-SES-RESUME: the friend room this tab is a guest of (sessionStorage `cp.session.v1` = {role:'guest', code} —
// data-model-erd section 8, Phillip's key). /join without a fragment (a refresh) reconnects with it (SC13).
// sessionStorage is per tab, so another tab of the same browser never inherits it. The code is the only value:
// no nickname, no rpk, no device secret. Storage that throws (blocked, private mode) reads as "no room".
import { parseRoomCode } from '@/net';

const KEY = 'cp.session.v1';

export function getActiveGuestRoom(): { code: string } | null {
  try {
    const raw: unknown = JSON.parse(sessionStorage.getItem(KEY) ?? 'null');
    if (typeof raw !== 'object' || raw === null) return null;
    const { role, code } = raw as { role?: unknown; code?: unknown };
    if (role !== 'guest' || typeof code !== 'string') return null;
    return { code: parseRoomCode(code) };
  } catch {
    return null; // unreadable storage or a malformed / tampered value
  }
}

export function clearActiveGuestRoom(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // nothing stored, nothing to clear
  }
}

/**
 * Clears cp.session.v1 only while it still names `code`. A guest client ends with this, not clearActiveGuestRoom():
 * the app may already have made the client of the next room in this tab (T-01: join, then retire the old one), and
 * the old client must not erase the new room's reconnect entry. Same effect as clearActiveGuestRoom() otherwise.
 */
export function forgetActiveGuestRoom(code: string): void {
  if (getActiveGuestRoom()?.code === code) clearActiveGuestRoom();
}

export function setActiveGuestRoom(code: string): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ role: 'guest', code }));
  } catch {
    // a refresh then simply cannot rejoin by itself; the link still works
  }
}
