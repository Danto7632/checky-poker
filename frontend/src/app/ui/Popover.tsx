// Popover (components.md 1.11) for required explanations behind an (i) IconButton, the seat menu (Mute chat, the
// host's Remove from room…) and the host's add-seat menu; Radix Popover handles focus and Esc. Menu items wrap
// themselves in PopoverClose so a choice closes the popover. It grows out of its trigger (M-POPOVER).
import type { ReactElement, ReactNode } from 'react';
import * as RadixPopover from '@radix-ui/react-popover';

export const PopoverClose = RadixPopover.Close;

/** `label` names the popover for screen readers when its content has no heading of its own. */
export function Popover({ trigger, label, children }: { trigger: ReactElement; label?: string; children: ReactNode }) {
  return (
    <RadixPopover.Root>
      <RadixPopover.Trigger asChild>{trigger}</RadixPopover.Trigger>
      <RadixPopover.Portal>
        <RadixPopover.Content aria-label={label} sideOffset={6} collisionPadding={8} data-motion="scale" className="motion-popover z-(--z-panel) max-w-xs rounded-md bg-raised p-3 text-small text-foreground shadow-e2">
          {children}
        </RadixPopover.Content>
      </RadixPopover.Portal>
    </RadixPopover.Root>
  );
}
