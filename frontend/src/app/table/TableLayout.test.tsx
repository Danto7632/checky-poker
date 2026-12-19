// 4-3 AC-17 ⑦ / w5-r3-design-pre §1 (MS-R2 run 2 O-1, WCAG 2.2 SC 2.4.11): on a narrow screen the R-02 card covers
// the empty seats' "+" — keyboard focus on a covered "+" makes the overlay step aside (opacity 0, no pointer), and
// nothing else does. happy-dom has no layout, so the boxes are stubbed (getBoundingClientRect) and the :focus-visible
// judgement goes through the Tooltip test hook — the same two inputs the browser gives.
//   ① covered "+" + keyboard focus -> data-yield   ② a "+" the card does not cover -> none   ③ pointer focus -> none
//   ④ then the card's own Copy link -> back          ⑤ Enter opens the "+" menu (a portal) -> stays; Esc -> stays
//   ⑥ pointerdown anywhere in the layout -> back
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeClient } from '@/session';
import { renderRoutes } from '../testing/render';
import { installDomShims } from '../testing/setup-dom';
import { setFocusVisibleForTest } from '../ui/Tooltip';
import { TableScreen } from './TableScreen';

installDomShims();
const rect = (x: number, y: number, w: number, h: number) => ({ x, y, left: x, top: y, width: w, height: h, right: x + w, bottom: y + h, toJSON: () => ({}) }) as DOMRect;

let keyboard = true;
beforeEach(() => {
  keyboard = true;
  setFocusVisibleForTest(() => keyboard);
});
afterEach(() => {
  setFocusVisibleForTest(null);
  cleanup();
  vi.restoreAllMocks();
});

function hostWaiting() {
  const client = createFakeClient('waiting');
  renderRoutes([{ path: '/t', element: <TableScreen client={client} room={{ role: 'host', host: client, onCloseRoom: vi.fn(), onCancelWait: vi.fn() }} computeMetrics={undefined} liveOdds={false} onLiveOdds={vi.fn()} onLeave={vi.fn()} onRestart={vi.fn()} /> }], '/t');
}

/** The card sits at (40, 100) 300 x 400; "+" of seat 1 under it, "+" of seat 2 clear of it. */
function layout() {
  const card = screen.getByTestId('T-01.overlay').firstElementChild as HTMLElement;
  vi.spyOn(card, 'getBoundingClientRect').mockReturnValue(rect(40, 100, 300, 400));
  const covered = screen.getByTestId('T-01.addSeat1');
  const clear = screen.getByTestId('T-01.addSeat2');
  vi.spyOn(covered, 'getBoundingClientRect').mockReturnValue(rect(100, 200, 44, 44));
  vi.spyOn(clear, 'getBoundingClientRect').mockReturnValue(rect(360, 200, 44, 44));
  return { covered, clear };
}
const yielded = () => screen.getByTestId('T-01.overlay').getAttribute('data-yield') === 'true';

describe('the R-02 overlay yields to keyboard focus it covers (2.4.11)', () => {
  it('① covered "+" with keyboard focus -> data-yield, the card goes transparent and click-through', async () => {
    hostWaiting();
    await screen.findByTestId('R-02.card');
    const { covered } = layout();
    act(() => covered.focus());
    expect(yielded()).toBe(true);
    expect(screen.getByTestId('T-01.overlay').className).toContain('*:opacity-0');
    expect(screen.getByTestId('T-01.overlay').className).toContain('*:pointer-events-none');
    // Nothing leaves the accessibility tree or the Tab order.
    expect(screen.getByTestId('R-02.card').closest('[aria-hidden="true"], [inert]')).toBeNull();
  });

  it('② a "+" the card does not cover -> no yield', async () => {
    hostWaiting();
    await screen.findByTestId('R-02.card');
    const { clear } = layout();
    act(() => clear.focus());
    expect(yielded()).toBe(false);
  });

  it('③ pointer focus on the covered "+" (not :focus-visible) -> no yield (R2-L4 D-1 mouse path)', async () => {
    hostWaiting();
    await screen.findByTestId('R-02.card');
    keyboard = false;
    const { covered } = layout();
    act(() => covered.focus());
    expect(yielded()).toBe(false);
  });

  it('④ then the card\'s own Copy link -> the card comes back', async () => {
    hostWaiting();
    await screen.findByTestId('R-02.card');
    const { covered } = layout();
    act(() => covered.focus());
    expect(yielded()).toBe(true);
    act(() => screen.getByTestId('R-02.copyLink').focus());
    expect(yielded()).toBe(false);
  });

  it('⑤ Enter on the covered "+" opens its menu (a portal): the card stays aside, and after Esc too', async () => {
    hostWaiting();
    await screen.findByTestId('R-02.card');
    const { covered } = layout();
    act(() => covered.focus());
    fireEvent.click(covered);
    const menu = await screen.findByTestId('T-04.menu');
    expect(document.body.contains(menu)).toBe(true);
    expect(screen.getByTestId('T-01.felt').contains(menu)).toBe(false); // the Popover lives outside the layout root
    expect(yielded()).toBe(true);
    // A pointer used inside the menu (a portal) does not bring the card back either.
    fireEvent.pointerDown(menu);
    expect(yielded()).toBe(true);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(yielded()).toBe(true);
  });

  it('⑥ a pointerdown in the layout -> the card comes back', async () => {
    hostWaiting();
    await screen.findByTestId('R-02.card');
    const { covered } = layout();
    act(() => covered.focus());
    expect(yielded()).toBe(true);
    fireEvent.pointerDown(screen.getByTestId('T-01.felt'));
    expect(yielded()).toBe(false);
  });
});
