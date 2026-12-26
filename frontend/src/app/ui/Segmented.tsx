// Segmented single choice (components.md 1.6): Radix RadioGroup = role="radiogroup" + role="radio", arrow keys
// move and select. 44 px items, tabular numbers, the selected item gets --ink-700 and a 2 px --text underline: one mark
// that slides from the last item to the new one (M-SLIDE), from where it is on the screen if it was still moving.
// When the visible label is shortened ("30s"), `srLabel` gives the full accessible name ("30 seconds").
// Width (components 1.6: 56 px minimum, flex-wrap when the items do not fit one row): every item starts from the same
// 56 px basis and grows by an equal share, so a row's items are equal width. The minimum width is left to the label
// (no min-w-*): a flex row breaks lines by each item's minimum, and an explicit 56 px minimum let a 76 px "250/500"
// shrink to 71.5 px at 320 px instead of moving to the next row, where the group's overflow clip cut it (MS-R1 run 2
// D-MS1R2-1). break-keep keeps a Japanese label whole like an English word; a label wider than the whole row — none
// today — is capped at the row and wraps inside its item (max-w-full + break-words) rather than being cut.
import { useId, useLayoutEffect, useRef } from 'react';
import * as RadioGroup from '@radix-ui/react-radio-group';
import { canAnimate, motionTokens, prefersReducedMotion } from './motion';

export interface SegmentedOption<V extends string> {
  value: V;
  label: string;
  srLabel?: string | undefined;
  testId?: string | undefined;
  /** Not choosable now (e.g. PR-01 "AI bots" without a key); the reason is next to the control. */
  disabled?: boolean | undefined;
}

export interface SegmentedProps<V extends string> {
  label: string;
  options: readonly SegmentedOption<V>[];
  value: V;
  onChange: (value: V) => void;
  describedBy?: string | undefined;
}

export function Segmented<V extends string>({ label, options, value, onChange, describedBy }: SegmentedProps<V>) {
  const id = useId();
  const mark = useRef<HTMLSpanElement>(null);
  const was = useRef<DOMRect | null>(null);
  useLayoutEffect(() => {
    const from = was.current;
    const el = mark.current;
    was.current = null;
    if (from === null || el === null || prefersReducedMotion() || !canAnimate(el)) return;
    const to = el.getBoundingClientRect();
    const { base, easeSpring } = motionTokens();
    el.animate(
      [
        { transformOrigin: '0 0', transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scaleX(${from.width / to.width})` },
        { transformOrigin: '0 0', transform: 'none' },
      ],
      { duration: base, easing: easeSpring },
    );
  }, [value]);
  return (
    <div className="flex flex-col gap-1">
      <span id={id} className="text-small font-medium text-muted-foreground">
        {label}
      </span>
      <RadioGroup.Root
        aria-labelledby={id}
        aria-describedby={describedBy}
        value={value}
        onValueChange={(v) => {
          const picked = options.find((o) => o.value === v);
          if (picked === undefined) return;
          was.current = mark.current?.getBoundingClientRect() ?? null;
          onChange(picked.value);
        }}
        orientation="horizontal"
        loop
        className="flex w-full flex-wrap overflow-hidden rounded-md border border-border-strong"
      >
        {options.map((o) => (
          <RadioGroup.Item
            key={o.value}
            value={o.value}
            aria-label={o.srLabel}
            data-testid={o.testId}
            disabled={o.disabled}
            className="press-row num relative isolate min-h-11 max-w-full grow basis-14 border-b-2 break-words break-keep border-transparent px-3 text-body text-muted-foreground hover:text-foreground data-[state=checked]:text-foreground disabled:opacity-45"
          >
            {/* Not RadioGroup.Indicator: it comes a render later, when there is nothing to slide from any more. */}
            {o.value === value ? <span ref={mark} aria-hidden="true" className="absolute inset-x-0 top-0 -bottom-0.5 -z-1 border-b-2 border-foreground bg-ink-700" data-segment-mark="" /> : null}
            {o.label}
          </RadioGroup.Item>
        ))}
      </RadioGroup.Root>
    </div>
  );
}
