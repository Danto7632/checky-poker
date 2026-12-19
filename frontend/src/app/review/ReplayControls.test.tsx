// Story 4-3 AC-2 controls (US32 AC2, accessibility.md §3, 1-3 review M2) + design-pre §7.5 tempo: ← / → step, Shift
// jumps a street, Space plays / pauses; all ignored while a dialog or sheet is open or a field has focus; the slider
// has button alternatives; autoplay follows M-DEMO (900 / +1,200 thought / +600 deal, halved at 2×), stops at the
// end, and never starts by itself under reduced motion.
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { replayFrames, type HandRecordV1 } from '@checky/engine/record';
import { renderI18n } from '../testing/render';
import { installDomShims } from '../testing/setup-dom';
import { nextStreetFrame, prevStreetFrame, stepDelay } from './record';
import { ReplayControls } from './ReplayControls';
import { useReplay } from './useReplay';

installDomShims();
const expected = import.meta.glob<HandRecordV1>('../../share/__golden__/v1/02-six-river.expected.json', { eager: true, import: 'default' });
const record = structuredClone(Object.values(expected)[0]!);
const frames = replayFrames(record);

function Harness({ initial = 0, autoplay = false }: { initial?: number; autoplay?: boolean }) {
  const r = useReplay(frames, initial, autoplay);
  return (
    <>
      <ReplayControls replay={r} screen="V-02" />
      <output data-testid="at">{r.i}</output>
      <output data-testid="playing">{String(r.playing)}</output>
    </>
  );
}
const at = () => Number(screen.getByTestId('at').textContent);
const key = (k: string, shift = false) => act(() => void fireEvent.keyDown(document.body, { key: k, shiftKey: shift }));

let reduce = false;
beforeEach(() => {
  reduce = false;
  window.matchMedia = ((q: string) => ({ matches: q.includes('reduce') ? reduce : false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('keyboard', () => {
  it('← / → step one frame, Shift + ← / → jump to a street start', () => {
    renderI18n(<Harness initial={3} />);
    key('ArrowRight');
    expect(at()).toBe(4);
    key('ArrowLeft');
    key('ArrowLeft');
    expect(at()).toBe(2);
    key('ArrowRight', true);
    expect(at()).toBe(nextStreetFrame(frames, 2));
    expect(frames[at()]!.street).not.toBe(frames[2]!.street);
    const k = at();
    key('ArrowLeft', true);
    expect(at()).toBe(prevStreetFrame(frames, k));
  });

  it('Space plays and pauses (not when a button has focus — its own click wins)', () => {
    renderI18n(<Harness />);
    key(' ');
    expect(screen.getByTestId('playing').textContent).toBe('true');
    expect(screen.getByRole('button', { name: 'Pause' })).toBeTruthy();
    key(' ');
    expect(screen.getByTestId('playing').textContent).toBe('false');
    const next = screen.getByTestId('V-02.next');
    next.focus();
    act(() => void fireEvent.keyDown(next, { key: ' ' }));
    expect(screen.getByTestId('playing').textContent).toBe('false');
  });

  it('with a dialog open (ShareSheet, DeleteAllDialog…) or in a text field, the keys do nothing (1-3 M2)', () => {
    renderI18n(<Harness initial={3} />);
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    document.body.appendChild(dialog);
    key('ArrowRight');
    key(' ');
    expect(at()).toBe(3);
    expect(screen.getByTestId('playing').textContent).toBe('false');
    dialog.remove();
    const field = document.createElement('input');
    document.body.appendChild(field);
    act(() => void fireEvent.keyDown(field, { key: 'ArrowRight' }));
    expect(at()).toBe(3);
    field.remove();
    key('ArrowRight');
    expect(at()).toBe(4);
  });
});

describe('buttons and slider', () => {
  it('the five buttons and the slider move the replay; ends disable their direction', () => {
    renderI18n(<Harness />);
    expect(screen.getByTestId('V-02.prev').getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(screen.getByTestId('V-02.next'));
    expect(at()).toBe(1);
    fireEvent.click(screen.getByTestId('V-02.nextStreet'));
    expect(at()).toBe(nextStreetFrame(frames, 1));
    fireEvent.click(screen.getByTestId('V-02.prevStreet'));
    expect(at()).toBe(prevStreetFrame(frames, nextStreetFrame(frames, 1)));
    fireEvent.change(screen.getByTestId('V-02.progress'), { target: { value: String(frames.length - 1) } });
    expect(at()).toBe(frames.length - 1);
    expect(screen.getByTestId('V-02.next').getAttribute('aria-disabled')).toBe('true');
    const slider = screen.getByRole('slider');
    expect(slider.getAttribute('aria-valuetext')).toBe(`Action ${frames.length - 1} of ${frames.length - 1}`);
  });
});

describe('autoplay (M-DEMO)', () => {
  it('waits stepDelay for each step, halves it at 2×, and stops on the last frame', () => {
    vi.useFakeTimers();
    renderI18n(<Harness autoplay />);
    expect(screen.getByTestId('playing').textContent).toBe('true');
    act(() => void vi.advanceTimersByTime(stepDelay(frames[1]!, 1) - 1));
    expect(at()).toBe(0);
    act(() => void vi.advanceTimersByTime(1));
    expect(at()).toBe(1);
    fireEvent.click(screen.getByTestId('V-02.speed'));
    expect(screen.getByTestId('V-02.speed').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: '2×', pressed: true })).toBe(screen.getByTestId('V-02.speed')); // the name stays "2×"
    act(() => void vi.advanceTimersByTime(stepDelay(frames[2]!, 2)));
    expect(at()).toBe(2);
    // Each step arms the next timer after React commits, so advance one step per act.
    for (let k = 0; k < frames.length; k += 1) act(() => void vi.advanceTimersByTime(3000));
    expect(at()).toBe(frames.length - 1);
    expect(screen.getByTestId('playing').textContent).toBe('false');
  });

  it('tempo: 900 ms a step, +1,200 with a thought, +600 on a deal frame', () => {
    const thought = frames.find((f) => f.thought !== null)!;
    const deal = frames.find((f) => f.action === null && f.i > 0)!;
    expect(stepDelay({ ...frames[1]!, thought: null }, 1)).toBe(900);
    expect(stepDelay(thought, 1)).toBe(2100);
    expect(stepDelay(deal, 1)).toBe(1500);
    expect(stepDelay(deal, 2)).toBe(750);
  });

  it('reduced motion: no autoplay on open; Play still plays', () => {
    reduce = true;
    vi.useFakeTimers();
    renderI18n(<Harness autoplay />);
    expect(screen.getByTestId('playing').textContent).toBe('false');
    act(() => void vi.advanceTimersByTime(10_000));
    expect(at()).toBe(0);
    fireEvent.click(screen.getByTestId('V-02.play'));
    act(() => void vi.advanceTimersByTime(stepDelay(frames[1]!, 1)));
    expect(at()).toBe(1);
  });
});

// w5-r3-design-pre §12.1 ③: one toggle named "2×" (the same name in both states, so aria-pressed carries the state), and
// the pressed look adds the Segmented selection mark — a 2 px --text bottom border — because ink-700 alone is about
// 1.6:1 against the page (WCAG 1.4.11). The classes are variants of aria-pressed, so only the pressed state gets them.
describe('speed toggle (design-pre §12.1 ③)', () => {
  it('name "2×" in both states; pressed adds the 2 px foreground bottom border (aria-pressed variants)', () => {
    renderI18n(<Harness />);
    const speed = screen.getByRole('button', { name: '2×', pressed: false });
    const classes = speed.className.split(/\s+/);
    expect(classes).toEqual(expect.arrayContaining(['aria-pressed:border-b-2', 'aria-pressed:border-b-foreground', 'aria-pressed:bg-ink-700', 'border', 'border-border-strong']));
    // Nothing un-prefixed would draw the mark in the 1× state.
    expect(classes.filter((c) => /^border-b-(\d|foreground)/.test(c))).toEqual([]);
    fireEvent.click(speed);
    expect(screen.getByRole('button', { name: '2×', pressed: true })).toBe(speed);
  });
});
