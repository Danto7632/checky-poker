import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installPress } from './press';

let remove: () => void;
beforeEach(() => {
  vi.useFakeTimers();
  document.body.replaceChildren();
  remove = installPress();
});
afterEach(() => {
  remove();
  vi.useRealTimers();
});

function element(className: string): HTMLElement {
  const el = document.createElement('button');
  el.className = className;
  el.append(document.createElement('span'));
  document.body.append(el);
  el.getBoundingClientRect = () => ({ left: 100, right: 200, top: 100, bottom: 144 }) as DOMRect;
  return el;
}

function send(el: Element, type: string, x: number, y: number, t: number): void {
  const e = new PointerEvent(type, { bubbles: true, pointerId: 1, button: 0, clientX: x, clientY: y });
  Object.defineProperty(e, 'timeStamp', { value: 1000 + t });
  el.dispatchEvent(e);
}
const pressed = (el: Element) => el.hasAttribute('data-pressed');

describe('installPress', () => {
  it('marks a button at the first touch, also from inside it, and lets go with the finger', () => {
    const el = element('press');
    send(el.firstElementChild!, 'pointerdown', 150, 120, 0);
    expect(pressed(el)).toBe(true);
    send(el, 'pointerup', 150, 120, 300);
    expect(pressed(el)).toBe(false);
  });

  it('a quick tap shows for a moment', () => {
    const el = element('press-icon');
    send(el, 'pointerdown', 150, 120, 0);
    send(el, 'pointerup', 150, 120, 20);
    expect(pressed(el)).toBe(true);
    vi.advanceTimersByTime(80);
    expect(pressed(el)).toBe(false);
  });

  it('leaving the button lets go, a little outside does not, coming back presses again', () => {
    const el = element('press');
    send(el, 'pointerdown', 150, 120, 0);
    send(el, 'pointermove', 208, 120, 20);
    expect(pressed(el)).toBe(true);
    send(el, 'pointermove', 240, 120, 40);
    expect(pressed(el)).toBe(false);
    send(el, 'pointermove', 150, 120, 60);
    expect(pressed(el)).toBe(true);
    send(el, 'pointercancel', 150, 120, 200);
    expect(pressed(el)).toBe(false);
  });

  it('a slider stays held wherever the finger goes', () => {
    const el = element('range');
    send(el, 'pointerdown', 150, 120, 0);
    send(el, 'pointermove', 500, 500, 20);
    expect(pressed(el)).toBe(true);
  });

  it('list rows and everything else are left to the browser', () => {
    const row = element('press-row');
    send(row, 'pointerdown', 150, 120, 0);
    expect(pressed(row)).toBe(false);
  });
});
