// ActionBar (components.md 3.8) — Fold (quiet, narrower) · Check or Call (secondary) · Bet…/Raise… (primary, with the
// smallest amount it can be: "from 500"), or All-in in the third slot when sizing is closed but all-in still puts in more
// than a call (format.separateAllIn, lead R0 M2 — otherwise Call is the all-in and the slot stays empty). Only legal
// actions are drawn (US8 AC1); amounts come from view.me.legal. Above them: "Your turn · 24s" (only "Your turn" when turn === null — practice No limit) and
// "To call · Pot". A rejected act() shows an inline critical banner above the bar and changes nothing else (US8 AC3);
// a rejected promise (Worker gone) only releases the buttons. Shortcuts: the player's
// keys for fold, call and bet (useActionShortcuts), Enter and Esc.
// While the sizer is open it brings its own first line (your turn, the presets), so this bar's line steps aside from
// 768 px on and the sizer fits the slot without moving the table.
// Layout C (a phone held sideways, `flat`): the bar fills the slot's column — the two lines at the top, the buttons one
// under the other at its foot (Fold, then Check or Call, then Bet or Raise nearest the thumb), each 44 to 64 px high.
import { useLayoutEffect, useRef, useState } from 'react';
import type { EngineAction, LegalActions } from '@checky/engine/protocol';
import type { Ack } from '@/session';
import { useT, type MessageKey } from '../i18n/useT';
import { Banner } from '../ui/Banner';
import { Button } from '../ui/Button';
import { Kbd } from '../ui/Kbd';
import { BetSizer } from './BetSizer';
import { FoldFreeDialog } from './FoldFreeDialog';
import { useChipFormat } from './chips';
import { separateAllIn, sizerRange, type TurnClock } from './format';
import { secondsOf, useCountdown } from './useCountdown';
import { useActionShortcuts, useKeyHint, useShortcuts } from './useShortcuts';

type ActErrorCode = 'E-ACT-NOT-YOUR-TURN' | 'E-ACT-ILLEGAL' | 'E-ACT-AMOUNT';
const ERROR_KEY: Record<ActErrorCode, MessageKey> = {
  'E-ACT-NOT-YOUR-TURN': 'act.err.notYourTurn',
  'E-ACT-ILLEGAL': 'act.err.illegal',
  'E-ACT-AMOUNT': 'sizer.err.min',
};
const isActError = (code: string): code is ActErrorCode => code in ERROR_KEY;

export interface ActionBarProps {
  legal: LegalActions;
  seat: number;
  pot: number;
  myBet: number;
  bb: number;
  turn: TurnClock | null;
  turnKey: string;
  onAct: (action: EngineAction) => Promise<Ack>;
}

/** Check, Call, Raise and All-in share the width Fold leaves; a long amount takes a second line within the same height. */
const WIDE = 'min-w-0 flex-1 leading-ui max-md:px-2 md:min-h-13 flat:max-h-16 flat:min-h-11 flat:px-2';

export function ActionBar({ legal, seat, pot, myBet, bb, turn, turnKey, onAct }: ActionBarProps) {
  const t = useT();
  const chips = useChipFormat();
  // The action type waiting for its Ack (<= 1 s, DV21): every button is blocked, the pressed one shows a spinner.
  const [pending, setPending] = useState<EngineAction['type'] | null>(null);
  const busy = pending !== null;
  const [error, setError] = useState<ActErrorCode | null>(null);
  const [sizing, setSizing] = useState(false);
  const left = useCountdown(turn?.remainingMs ?? null, turnKey);
  const range = sizerRange(legal);
  const toCall = legal.call?.amount ?? 0;
  // M-TURN rises on mount. When my next turn follows my last one directly (the street turned over) the bar is still
  // here, so its animation is played again; a remount would drop the keyboard focus from the button just pressed.
  const bar = useRef<HTMLDivElement>(null);
  const risenFor = useRef(turnKey);
  useLayoutEffect(() => {
    if (risenFor.current === turnKey) return;
    risenFor.current = turnKey;
    for (const animation of bar.current?.getAnimations?.() ?? []) {
      animation.cancel();
      animation.play();
    }
  }, [turnKey]);

  const send = (action: EngineAction) => {
    if (busy) return;
    setPending(action.type);
    setError(null);
    void onAct(action).then(
      (ack) => {
        setPending(null);
        // E-ACT-STALE and other codes are silent (errors.v1); only the three inline codes show.
        if (!ack.ok && isActError(ack.code)) setError(ack.code);
        if (ack.ok) setSizing(false);
      },
      // act() resolves by contract; a rejection (Worker gone) must not leave every button blocked for the turn. The
      // crash screen, if any, comes from the client's own state.
      () => setPending(null),
    );
  };
  // Play comfort 8: a fold while checking is free (button or shortcut) asks first; the dialog's Fold anyway sends it.
  const [askFold, setAskFold] = useState(false);
  const foldNow = () => legal.fold && send({ seat, type: 'fold' });
  const fold = () => (legal.check && legal.fold ? !busy && setAskFold(true) : foldNow());
  const checkOrCall = () => (legal.check ? send({ seat, type: 'check' }) : legal.call ? send({ seat, type: 'call' }) : undefined);
  const openSizer = () => range !== null && setSizing(true);
  useActionShortcuts(!sizing && !askFold, { fold, call: checkOrCall, raise: openSizer });
  const foldKey = useKeyHint('fold');
  const callKey = useKeyHint('call');
  const raiseKey = useKeyHint('raise');
  useShortcuts(foldKey !== null && sizing, { Escape: () => setSizing(false) });

  const errorText = error === null ? null : error === 'E-ACT-AMOUNT' && range ? t(range.kind === 'raise' ? 'sizer.err.min' : 'sizer.err.minBet', { n: chips.format(range.min) }) : t(ERROR_KEY[error]);
  const turnText = (
    <span className="font-semibold text-primary">
      {t('table.yourTurn')}
      {turn !== null && left !== null ? <span className="num"> · {t('table.secondsLeft', { s: String(secondsOf(left)) })}</span> : null}
    </span>
  );
  const facts = (
    <span className="num text-muted-foreground">
      {toCall > 0 ? `${t('table.toCall', { n: chips.format(toCall) })} · ` : ''}
      {t('table.pot')} {chips.format(pot)}
    </span>
  );
  return (
    <div ref={bar} className="motion-turn flex flex-col gap-2 border-t-2 border-primary bg-surface px-3 pt-3 pb-[max(var(--s-3),env(safe-area-inset-bottom))] md:px-6 flat:flex-1 flat:border-t-0 flat:border-l-2 flat:px-3" data-testid="T-01.actionBar" data-motion="move">
      <FoldFreeDialog open={askFold} onOpenChange={setAskFold} onCheck={() => send({ seat, type: 'check' })} onFold={foldNow} />
      {errorText ? <Banner tone="critical" testId="T-01.actError">{errorText}</Banner> : null}
      {sizing && range ? (
        <BetSizer legal={legal} range={range} seat={seat} pot={pot} myBet={myBet} bb={bb} busy={busy} onAct={send} onBack={() => setSizing(false)} head={turnText} facts={facts} />
      ) : (
        <>
          <div className="flex h-5.5 items-center justify-between gap-2 text-small flat:h-auto flat:flex-col flat:items-start flat:gap-0">
            {turnText}
            {facts}
          </div>
          <div className="flex gap-2 flat:mt-auto flat:min-h-0 flat:flex-1 flat:flex-col flat:justify-end">
            {legal.fold ? (
              <Button variant="ghost" size="xl" className="min-w-24 border border-border max-md:px-2 md:min-h-13 md:min-w-40 flat:max-h-16 flat:min-h-11 flat:min-w-0 flat:flex-1 flat:px-2" disabled={busy && pending !== 'fold'} loading={pending === 'fold'} onClick={fold} data-testid="T-01.fold">
                {t('table.fold')} {foldKey !== null ? <Kbd>{foldKey}</Kbd> : null}
              </Button>
            ) : null}
            {legal.check ? (
              <Button size="xl" className={WIDE} disabled={busy && pending !== 'check'} loading={pending === 'check'} onClick={checkOrCall} data-testid="T-01.check">
                {t('table.check')} {callKey !== null ? <Kbd>{callKey}</Kbd> : null}
              </Button>
            ) : legal.call ? (
              <Button size="xl" className={WIDE} disabled={busy && pending !== 'call'} loading={pending === 'call'} onClick={checkOrCall} data-testid="T-01.call">
                <span className="num">{t('table.call', { n: chips.format(legal.call.amount) })}</span> {callKey !== null ? <Kbd>{callKey}</Kbd> : null}
              </Button>
            ) : null}
            {range ? (
              <Button variant="primary" size="xl" className={WIDE} disabled={busy} onClick={openSizer} data-testid={range.kind === 'raise' ? 'T-01.raise' : 'T-01.bet'}>
                <span className="flex flex-wrap items-baseline justify-center gap-x-2 leading-ui">
                  {t(range.kind === 'raise' ? 'table.raise' : 'table.bet')}
                  <span className="num text-small font-semibold">{t('table.betFrom', { n: chips.format(range.min) })}</span>
                </span>
                {raiseKey !== null ? <Kbd onAccent>{raiseKey}</Kbd> : null}
              </Button>
            ) : separateAllIn(legal, myBet) ? (
              <Button variant="primary" size="xl" className={WIDE} disabled={busy && pending !== 'allin'} loading={pending === 'allin'} onClick={() => send({ seat, type: 'allin', to: legal.allIn.to })} data-testid="T-01.allIn">
                <span className="num">{t('sizer.allIn', { n: chips.format(legal.allIn.to) })}</span>
              </Button>
            ) : null}
          </div>
        </>
      )}
    </div>
  );
}
