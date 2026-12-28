// PreActionToggle (components.md 3.10, SS9 rule 4, G-8; play comfort 7): while I wait in the hand I may pick ONE of
// Check/Fold, Check, or Call N. When my turn arrives the pick is sent at once, once:
//   checkFold -> check when legal, else fold
//   check     -> check; cancelled (nothing sent) as soon as a bet makes checking impossible
//   call N    -> call; cancelled when the price is no longer N (a raise, or the price fell)
// The pick resets every hand. Never bets or raises; there is no "call any".
import { useEffect, useRef, useState } from 'react';
import type { EngineAction, LegalActions } from '@checky/engine/protocol';
import { useT } from '../i18n/useT';
import { Button } from '../ui/Button';
import { useChipFormat } from './chips';

export type PreChoice = { kind: 'checkFold' } | { kind: 'check' } | { kind: 'call'; amount: number } | null;

export interface PreActionProps {
  handId: string;
  /** Present when it is my turn; null while waiting. */
  legal: LegalActions | null;
  turnKey: string;
  seat: number;
  /** What a call costs me right now while I wait (0 = I could check). */
  toCall: number;
  onAct: (action: EngineAction) => void;
}

/** The action the Check/Fold pick sends for a given legal set. */
export function checkOrFold(legal: LegalActions, seat: number): EngineAction {
  return legal.check ? { seat, type: 'check' } : { seat, type: 'fold' };
}

/** What a pick sends on my turn, or null when the pick no longer fits (it is then dropped). */
export function preActionFor(choice: PreChoice, legal: LegalActions, seat: number): EngineAction | null {
  if (choice === null) return null;
  if (choice.kind === 'checkFold') return checkOrFold(legal, seat);
  if (choice.kind === 'check') return legal.check ? { seat, type: 'check' } : null;
  return legal.call !== null && legal.call !== undefined && legal.call.amount === choice.amount ? { seat, type: 'call' } : null;
}

export function usePreAction({ handId, legal, turnKey, seat, toCall, onAct }: PreActionProps): [PreChoice, (c: PreChoice) => void] {
  const [choice, setChoice] = useState<PreChoice>(null);
  const fired = useRef<string | null>(null);
  useEffect(() => setChoice(null), [handId]);
  // While waiting: a bet cancels Check, any price change cancels Call N.
  useEffect(() => {
    if (legal !== null) return;
    setChoice((c) => (c?.kind === 'check' && toCall > 0 ? null : c?.kind === 'call' && c.amount !== toCall ? null : c));
  }, [toCall, legal]);
  useEffect(() => {
    if (choice === null || legal === null || fired.current === turnKey) return;
    fired.current = turnKey;
    setChoice(null);
    const action = preActionFor(choice, legal, seat);
    if (action !== null) onAct(action);
  }, [choice, legal, turnKey, seat, onAct]);
  return [choice, setChoice];
}

export function PreActionToggle({ choice, toCall, onChange }: { choice: PreChoice; toCall: number; onChange: (c: PreChoice) => void }) {
  const t = useT();
  const chips = useChipFormat();
  // One pick at a time: pressing the picked one again clears it.
  const option = (c: Exclude<PreChoice, null>, label: string, testId: string) => {
    const on = choice?.kind === c.kind;
    return (
      <Button variant={on ? 'primary' : 'secondary'} aria-pressed={on} className="min-w-0 flex-1 flat:flex-none flat:px-2" onClick={() => onChange(on ? null : c)} data-testid={testId}>
        <span className="num">{label}</span>
      </Button>
    );
  };
  return (
    <div role="group" aria-label={t('pre.group')} className="flex w-full max-w-md gap-2 flat:flex-col" data-testid="T-01.preAction">
      {option({ kind: 'checkFold' }, t('pre.checkFold'), 'T-01.preCheckFold')}
      {toCall === 0 ? option({ kind: 'check' }, t('pre.check'), 'T-01.preCheck') : option({ kind: 'call', amount: toCall }, t('pre.call', { n: chips.format(toCall) }), 'T-01.preCall')}
    </div>
  );
}
