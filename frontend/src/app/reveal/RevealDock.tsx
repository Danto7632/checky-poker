// The < 1024 reveal sheet (ui-spec T-02: "bottom sheet, half open", components 5.1). It covers my area and the bottom slot, so its
// top block takes the hand result and the slot's next step (countdown or pause pill, or the T-06 / sit-out card) —
// the slot renders that content INTO `topRef` through a portal while the sheet is up, so it exists in one place
// only — and the RevealPanel follows. Half height (38dvh, the scroll is inside). On a phone held sideways (`flat`, hence
// the table's `table-live` mark on this element, which lives outside the table's root) it is a panel at the right, under
// the HUD and over the slot's column, which is as wide as it meanwhile (theme.css --dock-c-w; table/BottomSlot.tsx).
// Not modal: it opens by itself when a hand ends, so it must not take focus or block the table (a half-typed chat
// line, a screen reader's position). Close (button or Esc) puts the result and the next step back where they were,
// and the next hands leave them there until the player opens the thoughts again (reveal/useReveal `open`).
// The section can take focus (tabIndex -1, no ring — not a control) so that reopening it from the "Bot thoughts"
// button lands there (reveal/useTableReveal, design-pre §11.2); `sectionRef` is how the caller does that.
import type { ReactNode, RefCallback } from 'react';
import { ChevronDown } from 'lucide-react';
import { useT } from '../i18n/useT';
import { IconButton } from '../ui/IconButton';

export interface RevealDockProps {
  onClose: () => void;
  /** Receives the slot's next-step portal. */
  topRef: RefCallback<HTMLDivElement>;
  /** The sheet section itself (focus target when the user reopens it). */
  sectionRef?: RefCallback<HTMLElement> | undefined;
  /** The hand result, drawn above the next step. */
  result: ReactNode;
  panel: ReactNode;
}

export function RevealDock({ onClose, topRef, sectionRef, result, panel }: RevealDockProps) {
  const t = useT();
  return (
    <section
      ref={sectionRef}
      tabIndex={-1}
      aria-label={t('chat.thoughtsTab')}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
      }}
      className="motion-fade-in-base fixed inset-x-0 outline-none bottom-0 z-(--z-sheet) table-live flex max-h-[min(var(--sheet-max-h),38dvh)] flex-col rounded-t-lg bg-surface shadow-e3 lg:hidden flat:top-[calc(var(--safe-top)+2.75rem)] flat:right-(--safe-right) flat:left-auto flat:max-h-none flat:w-(--dock-c-w) flat:rounded-none flat:border-l flat:border-border"
      data-testid="T-02.sheet"
    >
      <div className="flex justify-end px-2 pt-1">
        <IconButton label={t('thoughts.hide')} icon={<ChevronDown width={20} height={20} />} onClick={onClose} data-testid="T-02.sheetClose" />
      </div>
      <div className="flex flex-col gap-4 overflow-y-auto px-4 pb-[max(var(--s-4),env(safe-area-inset-bottom))]">
        <div className="slot-col flex flex-col gap-3" data-testid="T-02.sheetTop">
          {result}
          <div ref={topRef} className="flex justify-center" />
        </div>
        {panel}
      </div>
    </section>
  );
}
