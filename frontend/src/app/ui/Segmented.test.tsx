// Segmented (components 1.6): 56 px minimum, flex-wrap when the items do not fit one row, a label is never cut.
// MS-R1 run 2 D-MS1R2-1: items were `min-w-14 flex-1`; the explicit 56 px minimum replaced the label's own minimum,
// so at 320 px "250/500" (76 px) shrank to 71.5 px instead of wrapping and the group's overflow clip cut it. happy-dom
// has no layout: the flex contract is checked here, the geometry in real Chrome at 320 / 360 / 200 % (frontend.md).
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Segmented } from './Segmented';

afterEach(cleanup);

const BLINDS = ['25/50', '50/100', '100/200', '250/500'].map((label, i) => ({ value: String(i), label, testId: `X-01.b${i}` }));

describe('Segmented', () => {
  it('items: equal 56 px basis that grows, no min-width override (the label is the minimum), capped at the row', () => {
    render(<Segmented label="Blinds" options={BLINDS} value="1" onChange={vi.fn()} />);
    const group = screen.getByRole('radiogroup', { name: 'Blinds' });
    expect(group.className.split(' ')).toEqual(expect.arrayContaining(['flex', 'flex-wrap']));
    for (const item of screen.getAllByRole('radio')) {
      const cls = item.className.split(' ');
      expect(cls).toEqual(expect.arrayContaining(['grow', 'basis-14', 'max-w-full', 'break-keep', 'break-words', 'min-h-11']));
      // flex-1 = basis 0, and any min-w-* replaces the content minimum the line breaking needs.
      expect(cls.filter((c) => c === 'flex-1' || /^min-w-/.test(c))).toEqual([]);
    }
  });

  it('a click picks one value; the checked item follows `value`', () => {
    const onChange = vi.fn();
    render(<Segmented label="Blinds" options={BLINDS} value="1" onChange={onChange} />);
    fireEvent.click(screen.getByTestId('X-01.b3'));
    expect(onChange).toHaveBeenLastCalledWith('3');
    expect(screen.getByTestId('X-01.b1').getAttribute('aria-checked')).toBe('true');
  });

  it('the mark slides to the new item from where the old one was on the screen', () => {
    // happy-dom has no layout: item n is at 100 * n.
    const animate = vi.fn();
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const n = Number(this.closest('[data-testid]')?.getAttribute('data-testid')?.slice(-1) ?? 0);
      return { left: 100 * n, top: 0, width: 80, height: 44 } as DOMRect;
    });
    Object.assign(HTMLElement.prototype, { animate });
    try {
      const view = render(<Segmented label="Blinds" options={BLINDS} value="0" onChange={vi.fn()} />);
      fireEvent.click(screen.getByTestId('X-01.b3'));
      view.rerender(<Segmented label="Blinds" options={BLINDS} value="3" onChange={vi.fn()} />);
      expect(animate).toHaveBeenCalledTimes(1);
      expect((animate.mock.calls[0]![0] as Keyframe[]).map((f) => f.transform)).toEqual(['translate(-300px, 0px) scaleX(1)', 'none']);
      // A value that comes from outside just shows.
      view.rerender(<Segmented label="Blinds" options={BLINDS} value="1" onChange={vi.fn()} />);
      expect(animate).toHaveBeenCalledTimes(1);
    } finally {
      rect.mockRestore();
      delete (HTMLElement.prototype as unknown as Record<string, unknown>).animate;
    }
  });
});
