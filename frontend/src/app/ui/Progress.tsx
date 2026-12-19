// Progress (components.md 1.14) for waits over 2 s with a known or unknown total. Without `value` it is an
// indeterminate progressbar (no aria-valuenow) and the caller shows a sentence saying what is happening. `max` (default
// 100) lets a count be the value itself: S-02 import shows aria-valuenow = records checked, aria-valuemax = total (PH-17).
import * as RadixProgress from '@radix-ui/react-progress';

export function Progress({ value, max = 100, label, testId }: { value?: number | undefined; max?: number; label: string; testId?: string }) {
  const filled = value === undefined || max <= 0 ? 30 : Math.min(100, (value / max) * 100);
  return (
    <RadixProgress.Root
      aria-label={label}
      value={value ?? null}
      max={max}
      data-testid={testId}
      className="relative h-2 w-full overflow-hidden rounded-pill bg-input"
    >
      <RadixProgress.Indicator
        className="h-full bg-foreground transition-transform motion-transition"
        style={{ transform: `translateX(-${100 - filled}%)` }}
      />
    </RadixProgress.Root>
  );
}
