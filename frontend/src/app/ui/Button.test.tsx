// Button sm hit area (lead R3-L22, w5-r4-design-pre §3.3): 36 px drawn, 44 px to press in every variant — a ::before
// 4 px past the visible border box. The bordered `secondary` extends 5 px from its padding box, the others 4 px.
// (Real-Chrome heights: frontend.md §30 — getComputedStyle(::before).height = 44 for secondary, ghost and primary.)
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Button, type ButtonVariant } from './Button';

afterEach(cleanup);

describe('Button sm', () => {
  it.each([
    ['primary', 'before:-inset-y-1'],
    ['secondary', 'before:-inset-y-1.25'],
    ['ghost', 'before:-inset-y-1'],
    ['danger', 'before:-inset-y-1'],
    ['link', 'before:-inset-y-1'],
  ] as const)('%s: a positioned ::before with %s', (variant: ButtonVariant, extension) => {
    render(<Button variant={variant} size="sm">x</Button>);
    const classes = screen.getByRole('button').className.split(/\s+/);
    expect(classes).toEqual(expect.arrayContaining(['relative', 'min-h-9', 'before:absolute', 'before:inset-x-0', extension]));
    expect(classes.filter((c) => c.startsWith('before:-inset-y-'))).toEqual([extension]);
  });

  it('other sizes have no ::before extension (they are 44 px or taller as drawn)', () => {
    render(<Button size="md">x</Button>);
    expect(screen.getByRole('button').className).not.toContain('before:');
  });
});
