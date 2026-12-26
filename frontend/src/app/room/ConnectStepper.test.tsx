// R-03 steps (AC-4, US17 AC1, w5-r1-design-pre 9.6): the stepper takes the step the screen chose — that one is current
// (aria-current="step", spinner), earlier ones done (check), later ones waiting; no "all done" state; no TURN step (U-R1-7: TURN has no UI).
import { cleanup, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderI18n } from '../testing/render';
import { ConnectStepper, JoiningScreen } from './ConnectStepper';

afterEach(cleanup);

const items = () => within(screen.getByTestId('R-03.steps')).getAllByRole('listitem');
/** Each step as drawn: current (spinner + aria-current) / done (check) / waiting (circle). */
const states = () =>
  items().map((li) => {
    const icon = li.querySelector('svg')!.getAttribute('class') ?? '';
    if (li.getAttribute('aria-current') === 'step') return icon.includes('animate-spin') ? 'current' : 'current?';
    return icon.includes('lucide-check') ? 'done' : icon.includes('lucide-circle') ? 'waiting' : '?';
  });

describe('ConnectStepper', () => {
  it.each([
    ['find', ['current', 'waiting', 'waiting']],
    ['connect', ['done', 'current', 'waiting']],
    ['seat', ['done', 'done', 'current']],
  ] as const)('%s -> %j', (step, expected) => {
    renderI18n(<ConnectStepper step={step} />);
    expect(states()).toEqual(expected);
    expect(items().filter((li) => li.getAttribute('aria-current') === 'step')).toHaveLength(1);
    expect(items().map((li) => li.textContent)).toEqual(['Finding the room', 'Connecting to the host', 'Joining the table']);
  });

  it('never shows the reserved "Trying another route" step (TURN has no step of its own, U-R1-7) — en and ja', () => {
    renderI18n(<JoiningScreen step="connect" display="K7M2Q-9XRT4" onCancel={vi.fn()} />);
    expect(screen.queryByText('Trying another route')).toBeNull();
    cleanup();
    renderI18n(<JoiningScreen step="connect" display="K7M2Q-9XRT4" onCancel={vi.fn()} />, 'ja');
    expect(screen.queryByText('別の経路を試しています')).toBeNull();
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['ルームを探しています', 'ホストに接続しています', 'テーブルに参加しています']);
  });

  it('the screen shows the code in XXXXX-XXXXX form and Cancel', () => {
    const onCancel = vi.fn();
    renderI18n(<JoiningScreen step="find" display="K7M2Q-9XRT4" onCancel={onCancel} />);
    expect(screen.getByTestId('R-03.code').textContent).toBe('Room K7M2Q-9XRT4');
    screen.getByTestId('R-03.cancel').click();
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('the one banner: offline (table.offline) or host lost (hostLost.title, no body), between the steps and Cancel', () => {
    renderI18n(<JoiningScreen step="seat" display="K7M2Q-9XRT4" notice="hostLost" onCancel={vi.fn()} />);
    const lost = screen.getByTestId('R-03.hostLost');
    expect(lost.textContent).toBe("The host's connection dropped");
    expect(lost.compareDocumentPosition(screen.getByTestId('R-03.steps')) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    expect(lost.compareDocumentPosition(screen.getByTestId('R-03.cancel')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByTestId('R-03.offline')).toBeNull();
    cleanup();
    renderI18n(<JoiningScreen step="seat" display="K7M2Q-9XRT4" notice="offline" onCancel={vi.fn()} />, 'ja');
    expect(screen.getByTestId('R-03.offline').textContent).toBe('オフラインです。ネットワークが戻ると再接続します。');
    expect(screen.queryByTestId('R-03.hostLost')).toBeNull();
    cleanup();
    renderI18n(<JoiningScreen step="seat" display="K7M2Q-9XRT4" notice="hostLost" onCancel={vi.fn()} />, 'ja');
    expect(screen.getByTestId('R-03.hostLost').textContent).toBe('ホストの接続が切れました');
  });
});
