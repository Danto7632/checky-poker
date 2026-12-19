// Tooltip (components.md 1.11): 400 ms delay, Esc closes, never the only source of required information (touch
// devices do not show it). Wraps Radix Tooltip; TooltipProvider sits once in App.
//
// What opens it (D-R4-1, MS-R0-3 run 4): a pointer hovering the trigger, or keyboard focus — focus that matches
// :focus-visible — and both after 400 ms (w5-r1-design-pre section 5). Radix opens at once on EVERY focus, so focus
// that a sheet gave back by script after a pointer close ("Open table menu" after Keep playing was tapped) opened the
// tooltip and left it over a seat until the next tap. So the trigger's onFocus always cancels Radix's own open (Radix
// composes handlers with checkForDefaultPrevented: preventDefault() skips it) and, when the browser draws a focus ring
// (`:focus-visible` heuristics: after Esc or Tab yes, after a pointer press no), opens the tooltip itself 400 ms
// later. Hover (mouse, pen) is still Radix's delayed open; Radix ignores touch hover. Closing stays Radix's (Esc, blur,
// pointer leaving, pointerdown); blur and pointerdown also cancel a focus open still waiting.
import { useEffect, useRef, useState, type FocusEvent, type ReactElement, type ReactNode } from 'react';
import * as RadixTooltip from '@radix-ui/react-tooltip';

const DELAY_MS = 400;

/** The browser's own judgement. Engines without the selector count every focus as visible (the old behaviour). */
function matchesFocusVisible(el: Element): boolean {
  try {
    return el.matches(':focus-visible');
  } catch {
    return true;
  }
}

let isFocusVisible: (el: Element) => boolean = matchesFocusVisible;

/**
 * Test hook: happy-dom reports every focus as :focus-visible, so unit tests inject the judgement (Jonnathan's
 * w5-r1-design-pre section 5). Pass null to restore the browser's.
 */
export function setFocusVisibleForTest(judge: ((el: Element) => boolean) | null): void {
  isFocusVisible = judge ?? matchesFocusVisible;
}

/**
 * Whether `el` holds keyboard-style focus (:focus-visible) by the same judgement the tooltip uses, test hook included —
 * also read by TableLayout's overlay yield (w5-r3-design-pre §1, WCAG 2.4.11).
 */
export function isKeyboardFocus(el: Element): boolean {
  return isFocusVisible(el);
}

export function TooltipProvider({ children }: { children: ReactNode }) {
  return <RadixTooltip.Provider delayDuration={DELAY_MS}>{children}</RadixTooltip.Provider>;
}

export function Tooltip({ content, children }: { content: string; children: ReactElement }) {
  const [open, setOpen] = useState(false);
  const focusTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelFocusOpen = () => {
    if (focusTimer.current !== null) clearTimeout(focusTimer.current);
    focusTimer.current = null;
  };
  useEffect(() => cancelFocusOpen, []);
  const onFocus = (e: FocusEvent<HTMLElement>) => {
    e.preventDefault();
    if (!isFocusVisible(e.currentTarget)) return;
    cancelFocusOpen();
    focusTimer.current = setTimeout(() => {
      focusTimer.current = null;
      setOpen(true);
    }, DELAY_MS);
  };
  return (
    <RadixTooltip.Root
      open={open}
      onOpenChange={(next) => {
        cancelFocusOpen();
        setOpen(next);
      }}
    >
      {/* Blur and pointerdown cancel a waiting focus open themselves: while the tooltip is still closed, Radix's close
          on blur/press changes nothing and so never reaches onOpenChange. */}
      <RadixTooltip.Trigger asChild onFocus={onFocus} onBlur={cancelFocusOpen} onPointerDown={cancelFocusOpen}>
        {children}
      </RadixTooltip.Trigger>
      <RadixTooltip.Portal>
        <RadixTooltip.Content
          sideOffset={6}
          className="z-(--z-toast) max-w-xs rounded-sm bg-raised px-2 py-1 text-small text-foreground shadow-e2"
        >
          {content}
        </RadixTooltip.Content>
      </RadixTooltip.Portal>
    </RadixTooltip.Root>
  );
}
