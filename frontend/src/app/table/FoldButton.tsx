// Folds and unfolds the bots' thoughts: the table's side panel (SidePanel) and the arena's live feed. The label names
// what a press does, and the icon points the way the panel goes: sideways for a side panel, up and down for the feed
// under the felt.
import { forwardRef } from 'react';
import { ChevronDown, ChevronUp, PanelRightClose, PanelRightOpen } from 'lucide-react';
import { useT } from '../i18n/useT';
import { IconButton } from '../ui/IconButton';
import { useAriaKey } from './useShortcuts';

export interface FoldButtonProps {
  open: boolean;
  onOpen: (open: boolean) => void;
  /** 'panel': the friend room's panel holds the chat as well. */
  what: 'thoughts' | 'panel';
  stacked?: boolean;
  testId: string;
}

export const FoldButton = forwardRef<HTMLButtonElement, FoldButtonProps>(function FoldButton({ open, onOpen, what, stacked = false, testId }, ref) {
  const t = useT();
  const Icon = stacked ? (open ? ChevronDown : ChevronUp) : open ? PanelRightClose : PanelRightOpen;
  return (
    <IconButton
      ref={ref}
      label={t(what === 'panel' ? (open ? 'panel.hide' : 'panel.show') : open ? 'thoughts.hide' : 'thoughts.show')}
      aria-keyshortcuts={useAriaKey('thoughts')}
      icon={<Icon width={20} height={20} />}
      onClick={() => onOpen(!open)}
      data-testid={testId}
    />
  );
});
