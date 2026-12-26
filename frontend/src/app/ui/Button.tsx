// Button (components.md 1.1). Variants and sizes map to tokens only; one `primary` per screen is a usage rule.
//
// Disabled buttons use aria-disabled instead of the native attribute so they stay focusable and screen readers
// can reach the reason text next to them; clicks are swallowed here. `loading` keeps the label and width and adds a
// spinner (aria-busy). The sm size (36 px) gets an invisible 44 px hit area (tokens --tap-min, accessibility.md §5 —
// above WCAG 2.5.8's 24): a ::before 4 px above and below the visible border box, in every variant (lead R3-L22,
// w5-r4-design-pre §3.3). An absolute ::before is laid out from the padding box, so the bordered `secondary` extends
// 5 px (1 px border + 4) where the others extend 4 — 36 + 8 = 44 for all. Neighbouring sm buttons stacked vertically
// need a gap >= 8 px (--s-2) so their hit areas do not overlap.
// Pressed, it gives way at once and springs back when it is let go (M-PRESS, theme.css .press); disabled and busy
// buttons do not move.
// Sizes are minimum heights and labels may wrap: a long ja label at 320 px / 200 % zoom grows the button instead of
// overflowing it (design-handoff section 9.3).
import { forwardRef, type ButtonHTMLAttributes, type MouseEvent, type ReactNode } from 'react';
import { clsx } from 'clsx';
import { Spinner } from './Spinner';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'link';
export type ButtonSize = 'sm' | 'md' | 'lg' | 'xl';

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'disabled'> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  disabled?: boolean | undefined;
  loading?: boolean | undefined;
  icon?: ReactNode;
}

const VARIANT: Record<ButtonVariant, string> = {
  primary: 'bg-primary text-primary-foreground hover:bg-primary-hover data-pressed:bg-primary-press',
  secondary: 'bg-input text-foreground border border-border-strong hover:bg-ink-700 data-pressed:bg-ink-700',
  ghost: 'bg-transparent text-muted-foreground hover:text-foreground data-pressed:bg-input data-pressed:text-foreground',
  danger: 'bg-critical text-primary-foreground data-pressed:opacity-85',
  link: 'bg-transparent text-info underline underline-offset-2 data-pressed:opacity-70',
};

/** The sm hit extension per variant: 4 px past the visible border box (see the header). */
const SM_HIT: Record<ButtonVariant, string> = {
  primary: 'before:-inset-y-1',
  secondary: 'before:-inset-y-1.25',
  ghost: 'before:-inset-y-1',
  danger: 'before:-inset-y-1',
  link: 'before:-inset-y-1',
};

const SIZE: Record<ButtonSize, string> = {
  sm: 'min-h-9 py-1 text-small font-semibold before:absolute before:inset-x-0',
  md: 'min-h-11 py-2 text-body font-semibold',
  lg: 'min-h-13 py-2 text-body font-semibold',
  xl: 'min-h-15 py-2 text-body font-bold',
};
/** Side padding; a link has none, so its words start where the text around it starts. */
const PAD: Record<ButtonSize, string> = { sm: 'px-3', md: 'px-4', lg: 'px-5', xl: 'px-6' };

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', disabled = false, loading = false, icon, className, onClick, children, ...rest },
  ref,
) {
  const blocked = disabled || loading;
  const handleClick = (e: MouseEvent<HTMLButtonElement>) => {
    if (blocked) {
      e.preventDefault();
      return;
    }
    onClick?.(e);
  };
  return (
    <button
      ref={ref}
      type="button"
      {...rest}
      aria-disabled={disabled ? true : undefined}
      aria-busy={loading ? true : undefined}
      onClick={handleClick}
      className={clsx(
        'press relative inline-flex select-none items-center justify-center gap-2 text-center rounded-md aria-disabled:opacity-45',
        VARIANT[variant],
        SIZE[size],
        variant === 'link' ? null : PAD[size],
        size === 'sm' ? SM_HIT[variant] : null,
        className,
      )}
    >
      {loading ? <Spinner size={16} /> : icon}
      {children}
    </button>
  );
});
