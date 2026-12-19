// "Share this hand" from a finished hand's result (FS-END-6; T-012; w5-r3-design-pre §3.2, §7.2) for the live table's
// RevealPanel and the arena feed's hand-end divider. The record is the one session saved for this device at COMPLETE
// (hands.get(handId)) — the screen never builds a record from a view.
//   offered   only while the view shows a COMPLETE hand, and on a practice / friend table only when I was dealt in
//             (view.me.holeCards — a dealt player keeps their cards even after folding): a hand I sat out is not
//             recorded (design-pre §3.1), so there is nothing to share. The arena records every hand it shows.
//   pressed   hands.get; null -> once more after 300 ms (the record sink writes asynchronously right at COMPLETE);
//             still null (that write failed: quota, memory storage…) -> no sheet, the button goes aria-disabled with
//             "This hand wasn't saved, so it can't be shared." under it (share.notSaved) until the next hand
//   lifetime  a sheet opened from a practice / friend table closes when the next hand starts (its result goes): a modal
//             over my turn's action bar once ran my clock out (D-R3-2). The record stays in V-01 for later. The arena
//             has no turn of mine, so its sheet stays.
// Without the app services in the tree (bare unit renders of the table) nothing is offered.
// The sheet is a static part of the table's chunk (with the encoder): the practice chunk is warmed after the gate, so
// a practice hand can be shared offline too — the link is made in this browser (scan-allow practice_flow, S9).
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { PlayerView } from '@checky/engine/protocol';
import type { HandRecordV1 } from '@checky/engine/record';
import { useT } from '../i18n/useT';
import { useOptionalServices } from '../shell/ServicesProvider';
import { ShareSheet } from './ShareSheet';

export const RETRY_MS = 300;

export interface ResultShare {
  /** undefined = no button. */
  onShare: (() => void) | undefined;
  /** share.notSaved for this hand, else null. */
  note: string | null;
  /** The sheet (render it once, anywhere in the screen). */
  layer: ReactNode;
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function useResultShare(view: PlayerView | null, kind: 'table' | 'arena'): ResultShare {
  const t = useT();
  const services = useOptionalServices();
  const handId = view !== null && view.hand?.street === 'COMPLETE' && view.result !== null ? view.result.handId : null;
  const offered = handId !== null && services !== null && (kind === 'arena' || view?.me.holeCards != null);
  const [unsaved, setUnsaved] = useState<string | null>(null);
  const [record, setRecord] = useState<HandRecordV1 | null>(null);
  const [open, setOpen] = useState(false);
  const current = useRef(handId);
  current.current = handId;

  // The next hand (or no result): a table sheet closes; the arena keeps showing what it was opened for.
  useEffect(() => {
    if (kind === 'table' && handId === null) setOpen(false);
  }, [kind, handId]);

  const onShare = async () => {
    if (handId === null || services === null) return;
    const hands = services.services.storage.hands;
    let rec = await hands.get(handId).catch(() => null);
    if (rec === null) {
      await wait(RETRY_MS);
      rec = await hands.get(handId).catch(() => null);
    }
    if (current.current !== handId) return; // the hand moved on while we waited
    if (rec === null) return setUnsaved(handId);
    setRecord(rec);
    setOpen(true);
  };
  return {
    onShare: offered ? () => void onShare() : undefined,
    note: offered && unsaved === handId ? t('share.notSaved') : null,
    layer: record !== null ? <ShareSheet open={open} onOpenChange={setOpen} record={record} /> : null,
  };
}
