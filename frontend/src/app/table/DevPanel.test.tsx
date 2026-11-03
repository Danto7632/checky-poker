// Dev panel (AC-7 Q-004): nothing without a tap (release builds return null); with one, the last envelopes (s, type),
// the last s and the heartbeat gap.
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { DevTap } from '@/session';
import { renderI18n } from '../testing/render';
import { DevPanel } from './DevPanel';

afterEach(cleanup);

describe('DevPanel', () => {
  it('getDevTap null -> no toggle at all', () => {
    renderI18n(<DevPanel tap={() => null} />);
    expect(screen.queryByTestId('T-05.devPanel')).toBeNull();
  });

  it('a tap with 20 envelopes -> 20 rows once opened', () => {
    const tap: DevTap = { mark: 'checky-dev-tap', envelopes: Array.from({ length: 20 }, (_, i) => ({ t: 'H.VIEW', s: i + 1, b: {} }) as unknown as DevTap['envelopes'][number]), lastS: 20, hbLatencyMs: 1003 };
    renderI18n(<DevPanel tap={() => tap} />);
    fireEvent.click(screen.getByTestId('T-05.devToggle'));
    expect(within(screen.getByTestId('T-05.devRows')).getAllByRole('row')).toHaveLength(20);
    expect(screen.getByTestId('T-05.devPanel').textContent).toContain('last s 20 · heartbeat gap 1003 ms');
  });
});
