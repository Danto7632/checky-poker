// My two hole cards (components.md 3.6): the biggest cards on the screen, one a little over the other and tilted -4/+4
// degrees like cards held in a hand (no tilt under reduced motion). `winning`: the cards of the winning hand, once a
// showdown decided it.
import type { Card } from '@checky/engine/protocol';
import { PlayingCard } from '../cards/PlayingCard';
import { cardState } from './format';

export function HoleCards({ cards, winning = null }: { cards: readonly [Card, Card]; winning?: ReadonlySet<Card> | null }) {
  return (
    <div className="flex" data-testid="T-01.holeCards" data-fx="hole">
      <PlayingCard card={cards[0]} size="hole" state={cardState(cards[0], winning)} className="-rotate-4 motion-reduce:rotate-0" />
      <PlayingCard card={cards[1]} size="hole" state={cardState(cards[1], winning)} className="-ml-3 rotate-4 motion-reduce:rotate-0 md:-ml-4" />
    </div>
  );
}
