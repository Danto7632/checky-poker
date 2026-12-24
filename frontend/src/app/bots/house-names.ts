// Names of the house bots ("Moss", "Vera", ...). They come from the dictionary once, in the host's UI language, when the
// bot is seated; from then on a bot name is data, like a nickname. A table never needs more than six; past that the list
// starts again with a number ("Moss 2").
import type { TFunction } from '../i18n/useT';

/** The n-th house bot name, n from 1. */
export function houseName(t: TFunction, n: number): string {
  const names = t('bot.houseNames').split('|');
  const round = Math.floor((n - 1) / names.length);
  const name = names[(n - 1) % names.length] ?? '';
  return round === 0 ? name : `${name} ${round + 1}`;
}

/** The same list without the player's own nickname: "June" is a likely one, and two Junes at a table cannot be told apart. */
export function houseNamesBeside(t: TFunction, own: string): (n: number) => string {
  return (n) => {
    let k = 0;
    for (let left = n; left > 0; ) {
      k += 1;
      if (houseName(t, k) !== own) left -= 1;
    }
    return houseName(t, k);
  };
}
