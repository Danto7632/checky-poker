// A native range input in our clothes (theme.css .range): arrow keys, Page Up/Down, Home, End and screen readers work
// without code, the knob is 24 px and grows while it is held. The 44 px height is the touch target.
import type { CSSProperties, InputHTMLAttributes } from 'react';
import { clsx } from 'clsx';

export interface RangeProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'min' | 'max'> {
  min: number;
  max: number;
  value: number;
}

export function Range({ min, max, value, className, ...rest }: RangeProps) {
  const fill = max > min ? (value - min) / (max - min) : 0;
  return (
    <input {...rest} type="range" min={min} max={max} value={value} style={{ '--range-fill': fill } as CSSProperties} className={clsx('range h-11 w-full cursor-pointer', className)} />
  );
}
