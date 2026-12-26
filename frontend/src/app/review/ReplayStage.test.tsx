// Story 4-3 AC-2 (US32, FS-HIS-2) + w5-r3-design-pre §7.3: ReplayStage draws a record's frames — the three golden
// records the story names, read from Stephen's v1 share goldens (their decoded `.expected.json`, read in place — no
// copy, AF-28): heads-up, side pots, bot reveals — each checked by verifyReplay first — plus an engine-made record with
// LLM bot thoughts.
//   last frame   stacks = record.endStacks, no pot on the felt, the result rows = the record's pots / returned
//   pot          after the blinds = sb + bb (bets in front, not yet collected — like the live table); the first flop
//                frame = everything put in preflop; never two copies of the same chips
//   cards        only frame.seats[].cards (mine, showdown hands, bot reveals) are face up — on every frame
//   ranks        rankDetail([...cards, ...board]) -> the live rank sentence (trips, wheel straight, royal flush; en/ja)
import { cleanup, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { Lang } from '@checky/engine/protocol';
import { rankDetail, replayFrames, verifyReplay, type HandRecordV1 } from '@checky/engine/record';
import { practiceRecords } from '../../../../packages/engine/test/helpers/records';
import { regressionRecords } from '../../../../packages/engine/test/helpers/regression';
import { formatChips, rankPartsFromDetail } from '../table/format';
import { useRankSentence } from '../table/HandResult';
import { renderI18n } from '../testing/render';
import { recordSet } from '../testing/review-fixtures';
import { installDomShims } from '../testing/setup-dom';
import { framePot } from './record';
import { ReplayStage } from './ReplayStage';

installDomShims();
afterEach(cleanup);
const R = recordSet(() => practiceRecords(60, 'andrew-r3'), () => regressionRecords('andrew-r3'));

const expected = import.meta.glob<HandRecordV1>('../../share/__golden__/v1/*.expected.json', { eager: true, import: 'default' });
const golden = (name: string): HandRecordV1 => {
  const found = Object.entries(expected).find(([path]) => path.endsWith(`/${name}.expected.json`));
  if (found === undefined) throw new Error(`golden ${name} missing`);
  return structuredClone(found[1]);
};
const GOLDEN: [string, () => HandRecordV1][] = [
  ['07-heads-up', () => golden('07-heads-up')],
  ['08-side-pots', () => golden('08-side-pots')],
  ['02-six-river (bot reveals)', () => golden('02-six-river')],
];

const seatLabel = (seat: number) => screen.getAllByRole('region').find((s) => (s.getAttribute('aria-label') ?? '').startsWith(`Seat ${seat + 1},`));

it('no showdown: people\'s cards are mentioned only when a person played', () => {
  const record: HandRecordV1 = { ...golden('07-heads-up'), showdown: [] };
  const last = replayFrames(record).at(-1)!;
  renderI18n(<ReplayStage record={record} frame={last} />);
  expect(screen.getByTestId('V-02.result').textContent).toContain('No showdown');
  cleanup();
  renderI18n(<ReplayStage record={{ ...record, seats: record.seats.map((s) => ({ ...s, kind: 'bot' })) }} frame={last} />);
  expect(screen.getByTestId('V-02.result').textContent).not.toContain('No showdown');
});

describe.each(GOLDEN)('%s', (_, make) => {
  const record = make();
  const frames = replayFrames(record);

  it('replays cleanly (premise)', () => {
    expect(verifyReplay(record)).toEqual({ ok: true });
    expect(frames.at(-1)!.street).toBe('COMPLETE');
  });

  it('last frame: every stack = endStacks, no pot on the felt, one result row per pot', () => {
    renderI18n(<ReplayStage record={record} frame={frames.at(-1)!} />);
    for (const { seat, stack } of record.endStacks) {
      expect(seatLabel(seat)?.getAttribute('aria-label')).toContain(`, ${formatChips(stack, 'en')} chip`);
    }
    expect(screen.queryByTestId('T-01.pot')).toBeNull();
    const result = screen.getByTestId('V-02.result');
    record.pots.forEach((pot, i) => expect(within(result).getByTestId(`V-02.pot${i}`).textContent).toContain(formatChips(pot.amount, 'en')));
    for (const r of record.returned) expect(within(result).getByTestId(`V-02.returned${r.seat}`).textContent).toContain(formatChips(r.amount, 'en'));
  });

  it('pot: after the big blind = sb + bb; first flop frame = everything put in preflop', () => {
    const afterBb = frames[2]!;
    expect(framePot(afterBb)?.total).toBe(record.table.sb + record.table.bb);
    const { unmount } = renderI18n(<ReplayStage record={record} frame={afterBb} />);
    expect(screen.getByTestId('T-01.pot').textContent).toContain(formatChips(record.table.sb + record.table.bb, 'en'));
    unmount();
    const flop = frames.findIndex((f) => f.street === 'FLOP' && f.action === null);
    if (flop > 0) {
      const preflop = record.actions.filter((a) => a.street === 'PREFLOP').reduce((s, a) => s + a.added, 0);
      expect(framePot(frames[flop]!)?.total).toBe(preflop);
    }
  });

  // Every frame, not only the last (Thomas 4-3 m-4 N9).
  it('face-up cards = the frame cards + board only, on EVERY frame', () => {
    const { rerender } = renderI18n(<ReplayStage record={record} frame={frames[0]!} />);
    let early = 0;
    frames.forEach((frame, i) => {
      rerender(<ReplayStage record={record} frame={frame} />);
      const faceUp = document.querySelectorAll('[data-testid="V-02.stage"] [role="img"]:not([aria-label="Face-down card"])').length;
      const shown = frame.seats.filter((s) => s.cards !== null).length * 2;
      expect(faceUp, `frame ${i}`).toBe(shown + frame.board.length);
      if (frame.street !== 'COMPLETE') early += 1;
    });
    expect(early).toBeGreaterThan(0);
  });

  // The engine's frames show every hole card the record knows from the first frame on, so on a real record the
  // showdown hands and the frame cards never differ. To bind "the stage draws frame.seats[].cards only", a frame
  // whose cards for a showdown seat are null must draw none for it, whatever record.showdown holds.
  it('a seat whose frame cards are null shows no face-up card, even when the record has its showdown hand', () => {
    const seat = record.showdown.find((s) => s.seat !== record.me.seat)?.seat ?? record.showdown[0]!.seat;
    const frame = frames[3]!;
    const hidden = { ...frame, seats: frame.seats.map((s) => (s.seat === seat ? { ...s, cards: null } : s)) };
    renderI18n(<ReplayStage record={record} frame={hidden} />);
    const faceUp = document.querySelectorAll('[data-testid="V-02.stage"] [role="img"]:not([aria-label="Face-down card"])').length;
    expect(faceUp).toBe(hidden.seats.filter((s) => s.cards !== null).length * 2 + hidden.board.length);
  });
});

describe('a bot thought shows under the felt for the action it explains', () => {
  it('the frame of an LLM decision with a thought reads "Thought · <bot>: <text>"', () => {
    const record = R.botTalk();
    const frames = replayFrames(record);
    const f = frames.find((x) => x.thought !== null)!;
    renderI18n(<ReplayStage record={record} frame={f} />);
    const line = screen.getByTestId('V-02.thought');
    expect(line.textContent).toContain(f.thought!);
    expect(line.getAttribute('lang')).toBe(record.lang);
  });
});

function Rank({ cards }: { cards: string[] }) {
  const sentence = useRankSentence();
  const d = rankDetail(cards as never);
  return <p>{d === null ? 'none' : sentence(rankPartsFromDetail(d))}</p>;
}

describe('showdown rank line from rankDetail (MA-R1-02, ui-spec §0.6) — the live sentence, no best5 needed', () => {
  it.each([
    ['en', ['7s', '7h', '7d', 'Kc', '2s', '9h', '4c'], 'Three of a kind, 7s'],
    ['en', ['Ah', '2c', '3d', '4s', '5h', 'Kd', 'Qc'], 'Straight, 5 high'],
    ['en', ['As', 'Ks', 'Qs', 'Js', 'Ts', '2d', '3c'], 'Royal flush'],
    ['ja', ['7s', '7h', '7d', 'Kc', '2s', '9h', '4c'], '7のスリーカード'],
    ['ja', ['Ah', '2c', '3d', '4s', '5h', 'Kd', 'Qc'], '5ハイのストレート'],
    ['ja', ['As', 'Ks', 'Qs', 'Js', 'Ts', '2d', '3c'], 'ロイヤルフラッシュ'],
    ['en', ['As', 'Kd'], 'none'],
  ] as const)('%s %j -> %s', (lang, cards, text) => {
    renderI18n(<Rank cards={[...cards]} />, lang as Lang);
    expect(screen.getByText(text)).toBeTruthy();
  });
});

describe('"· You" belongs to my own records only', () => {
  it('a shared hand (the goldens are decoded shared records) shows Hero without "You"; my copy of it shows "You"', () => {
    const shared = golden('07-heads-up');
    const frames = replayFrames(shared);
    const hero = shared.seats.find((s) => s.kind === 'me')!;
    const { unmount } = renderI18n(<ReplayStage record={shared} frame={frames.at(-1)!} />);
    expect(screen.getByTestId('V-02.stage').textContent).not.toContain('You');
    expect(screen.getByText('Hero')).toBeTruthy();
    unmount();
    renderI18n(<ReplayStage record={{ ...shared, mode: 'practice', shared: null }} frame={frames.at(-1)!} />);
    expect(seatLabel(hero.seat)).toBeTruthy();
    expect(screen.getByTestId('V-02.stage').textContent).toContain('You');
  });
});
