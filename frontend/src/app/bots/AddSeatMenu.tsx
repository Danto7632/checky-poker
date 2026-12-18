// T-04 add a seat (ui-spec T-04, components 6; US4 AC4, US24, D-B11). The host's empty-seat "+" opens this menu (it
// lives inside that Popover); R-02's "Add a bot while you wait" seats a house bot directly.
//   House bot   seated at once: style Balanced, named "House {n}" in the host's UI language once (bot names are data,
//               like nicknames — not re-translated for other viewers)
//   AI bot      opens AddBotSheet. Its second line names what can be picked there: "GPT, Claude, Gemini or a local
//               model" only when VITE_FEATURE_LOCAL_LLM is on, else "GPT, Claude or Gemini" (design-pre §11.3 — chosen
//               by the flag, not by changing the words, so turning Local back on is the env line alone, R2-L9). With no
//               key saved yet it reads "Add an AI key first" and the item opens the K-01 sheet instead; a saved key
//               then continues into AddBotSheet (C-AC3) — the caller (bots/useBotTable) owns both sheets.
// A refused addBot (E-ROOM-SEATS-FULL: a waiting player reserved the seat — capacity_rule) is the caller's toast.
import type { BotSpec, PlayerView } from '@checky/engine/protocol';
import { flags } from '@/config';
import { useT } from '../i18n/useT';
import { PopoverClose } from '../ui/Popover';

/** The house bot for the next free "House n" name on this table. */
export function houseBotSpec(view: PlayerView, name: (n: number) => string): BotSpec {
  const taken = new Set(view.seats.map((s) => s.occupant?.name));
  let n = 1;
  while (taken.has(name(n))) n += 1;
  return { engine: 'rule', style: 'balanced', provider: null, model: null, label: name(n) };
}

const ITEM = 'flex min-h-11 w-full flex-col items-start rounded-md px-3 py-2 text-left hover:bg-input';

export interface AddSeatMenuProps {
  onHouse: () => void;
  /** The AI item; `hasKey` false = no key saved yet (the item leads to the key sheet). Absent = house bots only. */
  ai?: { hasKey: boolean; onPick: () => void } | undefined;
}

export function AddSeatMenu({ onHouse, ai }: AddSeatMenuProps) {
  const t = useT();
  return (
    <ul className="flex flex-col" data-testid="T-04.menu">
      <li>
        {/* Inside the "+" popover: choosing closes it. */}
        <PopoverClose asChild>
          <button type="button" onClick={onHouse} className={ITEM} data-testid="T-04.house">
            <span className="text-body font-semibold text-foreground">{t('addSeat.house')}</span>
            <span className="text-small text-muted-foreground">{t('addSeat.house.sub')}</span>
          </button>
        </PopoverClose>
      </li>
      {ai !== undefined ? (
        <li>
          <PopoverClose asChild>
            <button type="button" onClick={ai.onPick} className={ITEM} data-testid="T-04.ai">
              <span className="text-body font-semibold text-foreground">{t('addSeat.ai')}</span>
              <span className="text-small text-muted-foreground">{t(!ai.hasKey ? 'addSeat.ai.noKey' : flags.FEATURE_LOCAL_LLM ? 'addSeat.ai.sub' : 'addSeat.ai.sub.cloud')}</span>
            </button>
          </PopoverClose>
        </li>
      ) : null}
    </ul>
  );
}
