// UsageMeter (3-3 AC-12, US22 AC3): "AI calls in this room n / cap" + a bar that turns --warn from 80 %, tokens = input +
// output or "Token count not reported", live from decider.subscribe, "—" before a decider exists; unsubscribed on
// unmount. The host's menu shows it under Host tools; a guest's menu has no Host tools at all.
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFakeClient } from '@/session';
import { TableScreen } from '../table/TableScreen';
import { fakeAi, fakeDecider } from '../testing/fake-ai';
import { renderI18n } from '../testing/render';
import { UsageMeter } from './UsageMeter';

afterEach(cleanup);

describe('UsageMeter', () => {
  it('counts, the 80 % band, tokens and live updates (en + ja); unsubscribes on unmount', () => {
    const d = fakeDecider({ calls: 12, cap: 300 });
    const { unmount } = renderI18n(<UsageMeter decider={d} />);
    expect(screen.getByTestId('T-05.usageMeter').textContent).toContain('AI calls in this room 12 / 300');
    expect(screen.getByTestId('T-05.usageBar').className).toContain('bg-foreground');
    expect(screen.getByTestId('T-05.usageTokens').textContent).toBe('Token count not reported');
    act(() => d.setUsage({ calls: 240, inputTokens: 1200, outputTokens: 34 }));
    expect(screen.getByTestId('T-05.usageMeter').textContent).toContain('AI calls in this room 240 / 300');
    expect(screen.getByTestId('T-05.usageBar').className).toContain('bg-warn');
    expect(screen.getByTestId('T-05.usageBar').style.width).toBe('80%');
    expect(screen.getByTestId('T-05.usageTokens').textContent).toBe('Tokens 1,234 (reported by the provider)');
    expect(screen.getByRole('meter').getAttribute('aria-valuenow')).toBe('240');
    unmount();
    expect(d.subscribe).toHaveBeenCalledTimes(1);
    cleanup();
    renderI18n(<UsageMeter decider={fakeDecider({ calls: 3, cap: 300 })} />, 'ja');
    expect(screen.getByTestId('T-05.usageMeter').textContent).toContain('このルームのAI呼び出し 3 / 300');
  });

  it('no decider yet: "—" in the number places', () => {
    renderI18n(<UsageMeter decider={null} />);
    expect(screen.getByTestId('T-05.usageMeter').textContent).toContain('AI calls in this room — / —');
    expect(screen.getByTestId('T-05.usageTokens').textContent).toBe('—');
  });
});

function table(role: 'host' | 'guest', decider = fakeDecider({ calls: 20, cap: 300 })) {
  const client = createFakeClient('my-turn'); // Lena (seat 5) is an AI bot
  renderI18n(
    <TableScreen
      client={client}
      room={{ role, host: role === 'host' ? client : null, onCloseRoom: vi.fn(), onCancelWait: vi.fn() }}
      computeMetrics={undefined}
      liveOdds={false}
      onLiveOdds={vi.fn()}
      onLeave={vi.fn()}
      onRestart={vi.fn()}
      {...(role === 'host' ? { bots: { decider, ai: fakeAi() } } : {})}
    />,
  );
}

describe('AI usage in the table menu (T-05)', () => {
  it('host: Host tools ends with "AI usage" and the meter', () => {
    table('host');
    fireEvent.click(screen.getByTestId('T-01.menu'));
    const host = screen.getByTestId('T-05.host');
    expect(host.querySelector('[data-testid="T-05.usage"]')?.textContent).toContain('AI usage');
    expect(host.textContent).toContain('AI calls in this room 20 / 300');
  });

  it('guest: no Host tools, no usage, no cap banners (ADR-0009)', () => {
    table('guest');
    fireEvent.click(screen.getByTestId('T-01.menu'));
    expect(screen.queryByTestId('T-05.host')).toBeNull();
    expect(screen.queryByTestId('T-05.usage')).toBeNull();
    expect(document.body.textContent).not.toContain('AI calls');
  });
});
