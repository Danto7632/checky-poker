// R-05 variant (ui-spec-entry R-05, contract H.REJECT + 1.0.4-p1 F-JN-03). The screen draws only the result code: no
// host name, no seat list (SS5-AC1). E-JOIN-OTHER-TAB arrives two ways and conn.hostTab tells them apart:
//   hostTab true  -> this tab is the HOST's own other tab (H.REJECT, admission row 2): retrying is rejected again, so
//                    the variant has no "Use this tab";
//   hostTab false -> my seat moved to another tab of mine (N-OTHER-TAB on the earlier connection): "Use this tab"
//                    makes this tab the later connection, which gets the seat (exceptions E-JOIN-OTHER-TAB 1).
// snapshot.notices is not consulted: hostTab is the contract's discriminator (the [interpretation] that looked for
// N-OTHER-TAB was dropped).
import type { ErrorCode } from '@/config';

export type RejectVariant = 'full' | 'locked' | 'kicked' | 'version' | 'other_tab' | 'other_tab_host';

const BY_CODE: Partial<Record<ErrorCode, RejectVariant>> = {
  'E-JOIN-FULL': 'full',
  'E-JOIN-LOCKED': 'locked',
  'E-JOIN-KICKED': 'kicked',
  'E-JOIN-VERSION': 'version',
  'E-JOIN-OTHER-TAB': 'other_tab',
};

/** The R-05 variant for a failed join, or null when the error is not an admission rejection. */
export function rejectVariant(conn: { error: ErrorCode | null; hostTab: boolean }): RejectVariant | null {
  const variant = conn.error === null ? undefined : BY_CODE[conn.error];
  if (variant === undefined) return null;
  return variant === 'other_tab' && conn.hostTab ? 'other_tab_host' : variant;
}
