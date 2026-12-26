// The sheet's header is a handle below 768 px (motion-spec M-DRAG). happy-dom has no layout and no animations, so the
// height and Element.animate are given here; the movement itself is checked in Chrome (e2e release/feel.spec.mjs).
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Sheet } from './Sheet';

let phone = true;
let reduced = false;
const animate = vi.fn((_frames: Keyframe[], _timing: KeyframeAnimationOptions) => ({}) as Animation);

beforeEach(() => {
  phone = true;
  reduced = false;
  animate.mockClear();
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduced-motion') ? reduced : phone, addEventListener: () => undefined, removeEventListener: () => undefined }));
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ height: 400, width: 390, top: 0, left: 0, right: 390, bottom: 400, x: 0, y: 0 } as DOMRect);
  Object.assign(HTMLElement.prototype, { animate, getAnimations: () => [], setPointerCapture: () => undefined });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  for (const name of ['animate', 'getAnimations', 'setPointerCapture']) delete (HTMLElement.prototype as unknown as Record<string, unknown>)[name];
});

function open(onOpenChange = vi.fn()) {
  render(
    <Sheet open onOpenChange={onOpenChange} title="Menu" closeLabel="Close" testId="X-01.sheet">
      body
    </Sheet>,
  );
  const sheet = screen.getByTestId('X-01.sheet');
  const handle = sheet.querySelector<HTMLElement>('[data-sheet-handle]')!;
  // React reads timeStamp from the event itself, so it is set by hand: [finger y, ms].
  const send = (type: string, y: number, t: number, target: Element = handle) => {
    const event = new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, button: 0, clientY: y });
    Object.defineProperty(event, 'timeStamp', { value: 1000 + t }); // React takes 0 for "none"
    act(() => void fireEvent(target, event));
  };
  return { sheet, send, onOpenChange };
}

describe('Sheet: dragging the header', () => {
  it('follows the finger one to one, and with resistance above its place', () => {
    const { sheet, send } = open();
    send('pointerdown', 100, 0);
    send('pointermove', 160, 16);
    expect(sheet.style.transform).toBe('translateY(60px)');
    send('pointermove', 20, 32);
    const up = Number(/translateY\((-[\d.]+)px\)/.exec(sheet.style.transform)![1]);
    expect(up).toBeLessThan(0);
    expect(up).toBeGreaterThan(-80);
  });

  it('let go near its place it springs back; past the middle, or flicked, it closes', () => {
    const slow = open();
    slow.send('pointerdown', 100, 0);
    slow.send('pointermove', 180, 400);
    slow.send('pointerup', 180, 800);
    expect(slow.onOpenChange).not.toHaveBeenCalled();
    expect(slow.sheet.style.transform).toBe('');
    expect(animate.mock.calls[0]![0][0]).toEqual({ transform: 'translateY(80px)' });
    cleanup();

    const far = open();
    far.send('pointerdown', 100, 0);
    far.send('pointermove', 340, 400);
    far.send('pointerup', 340, 800);
    expect(far.onOpenChange).toHaveBeenCalledWith(false);
    cleanup();

    const flick = open();
    flick.send('pointerdown', 100, 0);
    flick.send('pointermove', 130, 16);
    flick.send('pointermove', 170, 32);
    flick.send('pointerup', 170, 33);
    expect(flick.onOpenChange).toHaveBeenCalledWith(false);
  });

  it('a cancelled touch springs back, however far it was', () => {
    const { send, onOpenChange } = open();
    send('pointerdown', 100, 0);
    send('pointermove', 400, 16);
    send('pointercancel', 400, 20);
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(animate).toHaveBeenCalled();
  });

  it('nothing moves from the close button, from 768 px up, or under reduced motion', () => {
    const { sheet, send } = open();
    send('pointerdown', 100, 0, screen.getByRole('button', { name: 'Close' }));
    send('pointermove', 300, 16);
    expect(sheet.style.transform).toBe('');
    phone = false;
    send('pointerdown', 100, 40);
    send('pointermove', 300, 56);
    expect(sheet.style.transform).toBe('');
    phone = true;
    reduced = true;
    send('pointerdown', 100, 80);
    send('pointermove', 300, 96);
    expect(sheet.style.transform).toBe('');
  });
});
