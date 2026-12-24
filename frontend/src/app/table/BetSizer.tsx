// BetSizer (components.md 3.9). The value is the contract "to" (street total after the action). The range comes
// from legal only (raise.minTo..maxTo or bet.min..max) — the screen never computes a minimum raise (B-E4).
// Presets are display arithmetic (format.sizerPresets). Typing below the minimum disables confirm with
// "Minimum raise is X."; at or above the maximum the amount becomes All-in (legal.allIn.to) with a note.
// The confirm button is the only accent button on the table (D27/D-5).
// Unit: the amount is held in whole chips and the field shows it in chips or BB; what is sent is always the chips. BB
// on screen is rounded, so the confirm button then also gives the exact chips ("Raise to 12.3 BB  1,234 chips").
//
// Typed text (format.readAmount; review M3, ja is a launch language; reading rule fixed by R0-L20), on every keystroke:
//   1. NFKC — a Japanese IME types full-width digits (２５００) that `\d` does not match; NFKC maps them to ASCII, and
//      '，' to ',', the ideographic and no-break spaces to ' '.
//   2. Drop every ASCII ',' and ' ': digit grouping as people type it ("2,500", "2 500", "10,000 "). No grouping check.
//   3. What is left must be ASCII digits only. Anything else ("2.5", "2.5k", "-1", "2、500", a tab) disables confirm
//      with "Enter numbers only." instead of being guessed. An empty field reads as 0, i.e. the minimum error.
//      In BB a decimal point is allowed ("12.5"), and the shown minimum or all-in typed back means exactly that.
// The field keeps what was typed; the confirm label echoes the amount that would be sent ("2,5" -> "Raise to 25", so
// a locale decimal comma shows before anything is sent) and says "—" when there is no amount (rules 3 and empty).
// Enter and Escape are ignored while an IME is composing: the Enter that commits a composition must not also confirm
// a half-typed amount.
import { useState } from 'react';
import * as Slider from '@radix-ui/react-slider';
import type { EngineAction, LegalActions } from '@checky/engine/protocol';
import { useI18n } from '../i18n/useT';
import { Button } from '../ui/Button';
import { useChipFormat } from './chips';
import { formatChips, readAmount, sizerPresets, sizerText, type ChipUnit, type SizerRange } from './format';

export interface BetSizerProps {
  legal: LegalActions;
  range: SizerRange;
  seat: number;
  pot: number;
  myBet: number;
  bb: number;
  busy: boolean;
  onAct: (action: EngineAction) => void;
  onBack: () => void;
}

export function BetSizer({ legal, range, seat, pot, myBet, bb, busy, onAct, onBack }: BetSizerProps) {
  const { t, lang } = useI18n();
  const chips = useChipFormat();
  const { unit } = chips;
  // The last readable amount, and the text being typed. Text belongs to the unit it was typed in: after a unit switch
  // the field shows the amount again, in the new unit. Presets and the slider also drop the text.
  const [picked, setPicked] = useState(range.min);
  const [typing, setTyping] = useState<{ text: string; unit: ChipUnit } | null>(null);
  const text = typing !== null && typing.unit === unit ? typing.text : null;
  const read = text === null ? picked : readAmount(text, unit, bb, range);
  const notDigits = read === 'bad';
  const empty = read === 'empty';
  // '' reads as 0, i.e. below the minimum (same message as a small amount).
  const value = typeof read === 'number' ? read : 0;
  const allIn = !notDigits && value >= range.max;
  const tooSmall = !notDigits && !allIn && value < range.min;
  const blocked = notDigits || tooSmall;
  const toCall = legal.call?.amount ?? 0;
  const presets = sizerPresets(range, pot, myBet, toCall);
  const set = (n: number) => {
    setTyping(null);
    setPicked(Math.min(n, range.max));
  };
  const type = (next: string) => {
    setTyping({ text: next, unit });
    const amount = readAmount(next, unit, bb, range);
    if (typeof amount === 'number') setPicked(amount);
  };

  const confirm = () => {
    if (busy || blocked) return;
    if (allIn) onAct({ seat, type: 'allin', to: legal.allIn.to });
    else onAct({ seat, type: range.kind, to: value });
  };

  // No readable amount: the (disabled) confirm says "Raise to —" rather than a number the user never typed.
  const sent = notDigits || empty ? null : allIn ? legal.allIn.to : value;
  const amount = sent === null ? '—' : chips.format(sent);
  const confirmLabel = allIn ? t('sizer.confirm.allIn', { n: amount }) : t(range.kind === 'raise' ? 'sizer.confirm.raise' : 'sizer.confirm.bet', { n: amount });
  const errorId = 'betsizer-error';
  return (
    <div className="flex flex-col gap-3" data-testid="T-01.betSizer">
      <div className="flex flex-wrap gap-2">
        {presets.map((p) => (
          <Button key={p.id} size="sm" onClick={() => set(p.to)} data-testid={`T-01.preset${p.id[0]!.toUpperCase()}${p.id.slice(1)}`}>
            {p.id === 'min' ? t('sizer.min', { n: chips.format(p.to) }) : t(p.id === 'half' ? 'sizer.halfPot' : p.id === 'pot' ? 'sizer.pot' : 'sizer.threeQuarterPot')}
          </Button>
        ))}
        <Button size="sm" onClick={() => set(range.max)} data-testid="T-01.presetAllIn">
          {t('sizer.allIn', { n: chips.format(legal.allIn.to) })}
        </Button>
      </div>
      <div className="flex items-center gap-3">
        <Slider.Root
          min={range.min}
          max={range.max}
          step={bb}
          value={[Math.min(Math.max(value, range.min), range.max)]}
          onValueChange={([v]) => v !== undefined && set(v)}
          className="relative flex h-11 flex-1 touch-none items-center"
        >
          <Slider.Track className="relative h-1 flex-1 rounded-pill bg-input">
            <Slider.Range className="absolute h-full rounded-pill bg-foreground" />
          </Slider.Track>
          <Slider.Thumb aria-label={t('sizer.amount')} aria-valuetext={chips.format(Math.min(Math.max(value, range.min), range.max))} className="block size-6 rounded-pill bg-foreground shadow-e1" />
        </Slider.Root>
        <input
          inputMode={unit === 'bb' ? 'decimal' : 'numeric'}
          aria-label={t(unit === 'bb' ? 'sizer.amount.bb' : 'sizer.amount')}
          placeholder={t(unit === 'bb' ? 'sizer.amount.bb' : 'sizer.amount')}
          value={text ?? sizerText(picked, unit, bb)}
          onChange={(e) => type(e.target.value)}
          onKeyDown={(e) => {
            // keyCode 229 = "IME is processing" (Safari/Chrome send it with the committing Enter).
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (e.key === 'Enter') confirm();
            if (e.key === 'Escape') onBack();
          }}
          aria-invalid={blocked ? true : undefined}
          aria-describedby={blocked || allIn ? errorId : undefined}
          className="num h-11 w-28 rounded-md border border-border-strong bg-input px-3 text-body text-foreground"
          data-testid="T-01.sizerInput"
        />
      </div>
      {notDigits ? (
        <p id={errorId} className="text-small text-critical" role="alert">
          {t('sizer.err.digits')}
        </p>
      ) : tooSmall ? (
        <p id={errorId} className="text-small text-critical" role="alert">
          {t(range.kind === 'raise' ? 'sizer.err.min' : 'sizer.err.minBet', { n: chips.format(range.min) })}
        </p>
      ) : allIn && value > range.max ? (
        <p id={errorId} className="text-small text-muted-foreground">
          {t('sizer.clampAllIn')}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button variant="ghost" onClick={onBack} data-testid="T-01.sizerBack">
          {t('sizer.back')}
        </Button>
        <Button variant="primary" size="lg" className="flex-1" disabled={blocked} loading={busy} onClick={confirm} data-testid="T-01.sizerConfirm">
          {confirmLabel}
          {unit === 'bb' && sent !== null ? (
            <span className="num text-small font-normal" data-testid="T-01.sizerExact">
              {t('sizer.exactChips', { n: formatChips(sent, lang) })}
            </span>
          ) : null}
        </Button>
      </div>
    </div>
  );
}
