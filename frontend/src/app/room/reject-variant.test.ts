// R-05 variant judgement (AC-6): conn.hostTab is the only discriminator for E-JOIN-OTHER-TAB (1.0.4-p1 F-JN-03).
import { describe, expect, it } from 'vitest';
import { createFakeClient } from '@/session';
import { rejectVariant } from './reject-variant';

describe('rejectVariant', () => {
  it.each([
    ['E-JOIN-FULL', 'full'],
    ['E-JOIN-LOCKED', 'locked'],
    ['E-JOIN-KICKED', 'kicked'],
    ['E-JOIN-VERSION', 'version'],
    ['E-JOIN-OTHER-TAB', 'other_tab'],
  ] as const)('%s -> %s', (error, variant) => {
    expect(rejectVariant({ error, hostTab: false })).toBe(variant);
  });

  it('E-JOIN-OTHER-TAB with conn.hostTab true is the host\'s own other tab', () => {
    expect(rejectVariant({ error: 'E-JOIN-OTHER-TAB', hostTab: true })).toBe('other_tab_host');
    expect(rejectVariant(createFakeClient('other-tab-host').getSnapshot().conn)).toBe('other_tab_host');
  });

  it('only hostTab decides: an N-OTHER-TAB notice in the snapshot does not make it the host variant', () => {
    const snap = createFakeClient('join-failed:E-JOIN-OTHER-TAB').getSnapshot();
    const withNotice = { ...snap, notices: [{ code: 'N-OTHER-TAB' as const, p: {}, atMs: 1 }] };
    expect(rejectVariant(withNotice.conn)).toBe('other_tab');
  });

  it('connection failures and no error are not rejections', () => {
    expect(rejectVariant({ error: 'E-NET-ICE-FAILED', hostTab: false })).toBeNull();
    expect(rejectVariant({ error: null, hostTab: true })).toBeNull();
  });
});
