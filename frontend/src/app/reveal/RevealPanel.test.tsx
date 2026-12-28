// RevealPanel (components 5.1-5.2, ui-spec T-02; 3-3 AC-10, AC-19, MS-R2-1 screen part) and its placement on the live
// table (reveal/useTableReveal): in the DOM in the same render as the result (no skeleton, no timer); bots' cards and
// thoughts only (people's cards are not even in the input); Share only with onShare; >= 1024 the side panel switches
// to "Bot thoughts"; < 1024 the half sheet holds the hand result and the slot's next step ONCE (slot "moved"); typing
// in chat within 3 s gives a badge instead of the switch.
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeClient } from '@/session';
import { noteTyping } from '../chat/typing';
import { TableScreen } from '../table/TableScreen';
import { renderI18n } from '../testing/render';
import { liveClient } from '../testing/table-fixtures';
import { RevealPanel } from './RevealPanel';
import { outcomesFromResult } from './format';

const snap = () => createFakeClient('bot-reveal').getSnapshot();
const reveals = () => snap().view!.result!.botReveals;

let wide = true;
beforeEach(() => {
  wide = true;
  window.matchMedia = ((q: string) => ({
    matches: q.includes('1024') ? wide : !q.includes('orientation'),
    media: q,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
  noteTyping(Number.NEGATIVE_INFINITY);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('RevealPanel', () => {
  it('is in the DOM in the same render (no skeleton, no timer); bots only — a person\'s cards are nowhere', () => {
    const v = snap().view!;
    renderI18n(<RevealPanel reveals={reveals()} outcomes={outcomesFromResult(v.result!, v.hand!.actions, [4, 5])} handLabel="Hand #12" />);
    const panel = screen.getByRole('region', { name: /Bots show/ });
    expect(panel.textContent).toContain('Hand #12');
    expect(within(panel).getByTestId('T-02.bot4')).toBeTruthy();
    expect(within(panel).getByTestId('T-02.bot5')).toBeTruthy();
    // Kenji (seat 1, a person) showed Qs Qd at showdown: not in the panel, whose input is BotReveal[] only.
    expect(panel.querySelector('[aria-label="Queen of spades"]')).toBeNull();
    expect(screen.getByTestId('T-02.outcome4').textContent).toBe('Folded before the flop');
    expect(screen.getByTestId('T-02.headline5').textContent).toBe(reveals()[1]!.decisions.at(-1)!.thought);
  });

  it('expanded: every decision with street, action, THOUGHT, its CalcChips, and "Backup move" on the fallback one', () => {
    renderI18n(<RevealPanel reveals={reveals()} outcomes={{}} handLabel={null} />);
    const expand = screen.getByTestId('T-02.expand5');
    expect(expand.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(expand);
    expect(expand.getAttribute('aria-expanded')).toBe('true');
    const card = screen.getByTestId('T-02.bot5');
    const rows = card.querySelectorAll('[data-action-index]');
    expect(rows.length).toBe(reveals()[1]!.decisions.length);
    expect(rows[0]!.textContent).toContain('Preflop');
    expect(rows[0]!.textContent).toContain('Called 300');
    expect(rows[0]!.textContent).toContain('Thought');
    expect(rows[0]!.querySelector('[data-backup]')?.textContent).toBe("Backup move — the AI didn't answer in time");
    expect(rows[0]!.textContent).toContain('≈39.0%'); // CalcChips from the decision's MetricsLite
    expect(screen.getByText('Hide')).toBeTruthy();
  });

  it('a decision without metrics draws no chips; "What this bot could see" is a native disclosure', () => {
    const r = reveals()[0]!;
    renderI18n(<RevealPanel reveals={[{ ...r, decisions: r.decisions.map((d) => ({ ...d, metrics: null })) }]} outcomes={{}} handLabel={null} />);
    fireEvent.click(screen.getByTestId('T-02.expand4'));
    expect(screen.getByTestId('T-02.bot4').textContent).not.toContain('Win chance');
    const details = screen.getByTestId('T-02.bot4').querySelector('details')!;
    expect(details.querySelector('summary')!.textContent).toBe('What this bot could see');
    expect(details.textContent).toContain("Never anyone else's cards.");
  });

  it('the bottom is Share only, and only with onShare (no countdown, no Pause — R0-L19/L25)', () => {
    renderI18n(<RevealPanel reveals={reveals()} outcomes={{}} handLabel={null} />);
    expect(screen.queryByTestId('T-02.share')).toBeNull();
    cleanup();
    const onShare = vi.fn();
    renderI18n(<RevealPanel reveals={reveals()} outcomes={{}} handLabel={null} onShare={onShare} />);
    const panel = screen.getByTestId('T-02.revealPanel');
    const buttons = [...panel.querySelectorAll('button')].map((b) => b.textContent);
    expect(buttons.filter((b) => b !== 'Show every decision')).toEqual(['Share this hand']);
    expect(panel.textContent).not.toMatch(/Next hand|Pause/);
    fireEvent.click(screen.getByTestId('T-02.share'));
    expect(onShare).toHaveBeenCalledTimes(1);
  });

  it('M-REVEAL from tokens: the panel waits for the last card to land; headlines rise in seat order (data-motion move)', () => {
    renderI18n(<RevealPanel reveals={reveals()} outcomes={{}} handLabel={null} />);
    const panel = screen.getByTestId('T-02.revealPanel');
    expect(panel.className).toContain('motion-reveal-panel');
    expect(panel.style.animationDelay).toBe('calc(var(--dur-base) + 1 * var(--stagger) + var(--dur-reveal))');
    const h = screen.getByTestId('T-02.headline5');
    expect(h.dataset.motion).toBe('move'); // reduced motion keeps the fade only (tokens.css rule)
    expect(h.style.animationDelay).toBe('calc(calc(var(--dur-base) + 1 * var(--stagger) + var(--dur-reveal)) + 1 * var(--stagger))');
  });

  it('ja wording', () => {
    renderI18n(<RevealPanel reveals={reveals()} outcomes={{ 4: { kind: 'folded', foldedOn: 'PREFLOP' } }} handLabel="ハンド #12" />, 'ja');
    expect(screen.getByRole('region', { name: 'ボットが手札を公開' })).toBeTruthy();
    expect(screen.getByTestId('T-02.outcome4').textContent).toBe('プリフロップでフォールド');
  });
});

function table(friend: boolean, lang: 'en' | 'ja' = 'en') {
  const client = createFakeClient('bot-reveal');
  const room = friend ? { role: 'host' as const, host: client, onCloseRoom: vi.fn(), onCancelWait: vi.fn() } : undefined;
  renderI18n(
    room === undefined ? (
      <TableScreen client={client} computeMetrics={undefined} liveOdds={false} onLiveOdds={vi.fn()} onLeave={vi.fn()} onRestart={vi.fn()} />
    ) : (
      <TableScreen client={client} room={room} computeMetrics={undefined} liveOdds={false} onLiveOdds={vi.fn()} onLeave={vi.fn()} onRestart={vi.fn()} />
    ),
    lang,
  );
}

describe('placement on the live table (AC-10, AC-19)', () => {
  it('>= 1024, friend room: the side panel switches to "Bot thoughts" with the panel; result in my area, pill in the slot', () => {
    table(true);
    const side = screen.getByTestId('T-02.side');
    expect(within(side).getByTestId('T-02.tab').getAttribute('aria-selected')).toBe('true');
    expect(within(side).getByTestId('T-02.revealPanel')).toBeTruthy();
    expect(screen.getByTestId('T-01.hero').contains(screen.getByTestId('T-02.result'))).toBe(true);
    expect(screen.getByTestId('T-01.slot').dataset.mode).toBe('next');
    expect(screen.queryByTestId('T-02.sheet')).toBeNull();
  });

  it('>= 1024, practice: Bot thoughts alone under its heading (no chat UI in practice)', () => {
    table(false);
    const side = screen.getByTestId('T-02.side');
    expect(within(side).getByRole('heading', { name: 'Bot thoughts' })).toBeTruthy();
    expect(within(side).queryByRole('tablist')).toBeNull();
    expect(within(side).getByTestId('T-02.revealPanel')).toBeTruthy();
  });

  it('< 1024: the half sheet rises with the result + the next step on top (one copy), the slot keeps an empty frame', () => {
    wide = false;
    table(false);
    const sheet = screen.getByTestId('T-02.sheet');
    const top = within(sheet).getByTestId('T-02.sheetTop');
    expect(within(top).getAllByTestId('T-02.result')).toHaveLength(1);
    expect(screen.getAllByTestId('T-02.result')).toHaveLength(1); // not in my area as well
    expect(top.textContent).toContain('Next hand in 8');
    const slot = screen.getByTestId('T-01.slot');
    expect(slot.dataset.mode).toBe('moved');
    expect(slot.textContent).toBe('');
    expect(within(sheet).getByTestId('T-02.revealPanel')).toBeTruthy();
    // Not modal: focus did not move into it.
    expect(sheet.contains(document.activeElement)).toBe(false);
    // Close: the result and the pill go back where they were; "Bot thoughts" brings the sheet back.
    fireEvent.click(screen.getByTestId('T-02.sheetClose'));
    expect(screen.queryByTestId('T-02.sheet')).toBeNull();
    expect(screen.getByTestId('T-01.hero').contains(screen.getByTestId('T-02.result'))).toBe(true);
    expect(screen.getByTestId('T-01.slot').dataset.mode).toBe('next');
    fireEvent.click(screen.getByTestId('T-02.reopen'));
    expect(screen.getByTestId('T-02.sheet')).toBeTruthy();
  });

  // design-pre §11.2 (lead R2-L17): the button keeps its place and label words, now under table.thoughts.open, and
  // focus follows the user's own close / reopen — never the sheet's automatic rise.
  it('< 1024 focus: close button -> the "Bot thoughts" button; it reopens the sheet with focus on the sheet (failed: <body>)', () => {
    wide = false;
    table(false);
    expect(screen.getByTestId('T-02.sheet').contains(document.activeElement)).toBe(false); // automatic rise: no move
    fireEvent.click(screen.getByTestId('T-02.sheetClose'));
    expect(document.activeElement).toBe(screen.getByTestId('T-02.reopen'));
    fireEvent.click(screen.getByTestId('T-02.reopen'));
    const sheet = screen.getByTestId('T-02.sheet');
    expect(document.activeElement).toBe(sheet);
    expect(sheet.getAttribute('tabindex')).toBe('-1');
    expect(sheet.getAttribute('aria-label')).toBe('Bot thoughts');
  });

  it('< 1024 focus: Esc inside the sheet -> the "Bot thoughts" button', () => {
    wide = false;
    table(false);
    fireEvent.keyDown(within(screen.getByTestId('T-02.sheet')).getByTestId('T-02.revealPanel'), { key: 'Escape' });
    expect(screen.queryByTestId('T-02.sheet')).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId('T-02.reopen'));
  });

  it.each([
    ['en', 'Bot thoughts'],
    ['ja', 'ボットの本音'],
  ] as const)('< 1024 %s: the reopen button reads table.thoughts.open', (lang, label) => {
    wide = false;
    table(false, lang);
    fireEvent.click(screen.getByTestId('T-02.sheetClose'));
    expect(screen.getByTestId('T-02.reopen').textContent).toBe(label);
  });

  it('< 1024 typing protection: the button appears by itself and takes no focus', () => {
    wide = false;
    noteTyping();
    table(false);
    expect(screen.getByTestId('T-02.reopen')).toBeTruthy();
    expect(document.activeElement).toBe(document.body);
  });

  it('typing in chat within 3 s: no automatic switch or sheet — a badge only (input protection)', () => {
    noteTyping();
    table(true);
    expect(screen.getByTestId('T-03.tab').getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('T-02.tabBadge')).toBeTruthy();
    // Review m-2: the dot is aria-hidden, so the tab's name carries the news (two bots revealed); looked at -> plain.
    expect(screen.getByRole('tab', { name: 'Bot thoughts, 2 new' })).toBe(screen.getByTestId('T-02.tab'));
    expect(screen.queryByTestId('T-02.sheet')).toBeNull();
    fireEvent.mouseDown(screen.getByTestId('T-02.tab'), { button: 0 });
    expect(screen.getByRole('tab', { name: 'Bot thoughts' })).toBe(screen.getByTestId('T-02.tab'));
    expect(screen.queryByTestId('T-02.tabBadge')).toBeNull();
  });

  it('< 1024 typing: no sheet; the "Bot thoughts" button carries the dot', () => {
    wide = false;
    noteTyping();
    table(false);
    expect(screen.queryByTestId('T-02.sheet')).toBeNull();
    expect(screen.getByTestId('T-02.reopenBadge')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Bot thoughts, 2 new' })).toBe(screen.getByTestId('T-02.reopen'));
  });

  it('ja: the tab name with the news is table.thoughts.openNew', () => {
    noteTyping();
    table(true, 'ja');
    expect(screen.getByRole('tab', { name: 'ボットの本音、新着2件' })).toBe(screen.getByTestId('T-02.tab'));
  });
});

// design-pre §11.5 (lead R2-L17): below 1024 the only way into bot thoughts is the "Bot thoughts" button, and only
// while a result with reveals is on screen — no HUD 💭 (the canon follows the code), no practice HUD 💬.
describe('< 1024 entry points (guards)', () => {
  const hudNames = () => [...document.querySelectorAll('header button')].map((b) => b.getAttribute('aria-label') ?? b.textContent ?? '');
  function at(scenario: string, friend: boolean) {
    const client = createFakeClient(scenario);
    const room = friend ? { role: 'guest' as const, host: null, onCloseRoom: vi.fn(), onCancelWait: vi.fn() } : undefined;
    renderI18n(<TableScreen client={client} {...(room ? { room } : {})} computeMetrics={undefined} liveOdds={false} onLiveOdds={vi.fn()} onLeave={vi.fn()} onRestart={vi.fn()} />);
  }

  it('friend room before the first reveal: HUD = Leave · room chip · 💬 · ☰ (no 💭); no button or sheet to open', () => {
    wide = false;
    at('my-turn', true);
    expect(hudNames().some((n) => /thoughts/i.test(n))).toBe(false);
    expect(screen.getAllByTestId('T-01.chat')).toHaveLength(1);
    expect(screen.getAllByTestId('T-01.menu')).toHaveLength(1);
    expect(screen.queryByTestId('T-02.reopen')).toBeNull();
    expect(screen.queryByTestId('T-02.sheet')).toBeNull();
  });

  it('practice: HUD = Leave · room chip · ☰ below 768 (the pause control is md and up); no chat or thoughts icon', () => {
    wide = false;
    at('practice-my-turn', false);
    expect(screen.queryByTestId('T-01.chat')).toBeNull();
    expect(hudNames().some((n) => /thoughts|chat/i.test(n))).toBe(false);
    expect(screen.getAllByTestId('T-01.menu')).toHaveLength(1);
    expect(screen.getByTestId('T-01.pauseControl').className).toMatch(/(^| )hidden( |$)/);
    expect(screen.getByTestId('T-01.pauseControl').className).toContain('md:flex');
    expect(screen.queryByTestId('T-02.reopen')).toBeNull();
  });
});

// 4-3 AC-17 ③ (Thomas 3-3 re-review 3 m-13, design-pre §11.2): a focus request the reopen button never consumed —
// the user closed the sheet and the next hand removed the result in the same render — must not pull focus onto a LATER
// hand's button that appears by itself under input protection. Kills mutant R4 (the hand tag check removed from
// useTableReveal's focus request).
describe('< 1024 stale focus request (m-13)', () => {
  it('close + next hand in one render, then a typed-over reveal of a later hand: focus stays in the field', () => {
    wide = false;
    const client = liveClient('bot-reveal');
    const first = client.getSnapshot().view!;
    renderI18n(<TableScreen client={client} computeMetrics={undefined} liveOdds={false} onLiveOdds={vi.fn()} onLeave={vi.fn()} onRestart={vi.fn()} />);
    expect(screen.getByTestId('T-02.sheet')).toBeTruthy();
    act(() => {
      fireEvent.click(screen.getByTestId('T-02.sheetClose'));
      client.push((s) => ({ ...s, view: { ...first, result: null, hand: first.hand === null ? null : { ...first.hand, handId: 'next-hand', street: 'PREFLOP' }, room: { ...first.room, phase: 'IN_HAND' } } }));
    });
    expect(screen.queryByTestId('T-02.reopen')).toBeNull();
    const other = document.createElement('input');
    document.body.appendChild(other);
    other.focus();
    noteTyping();
    act(() => client.push((s) => ({ ...s, view: { ...first, result: { ...first.result!, handId: 'later-hand' }, hand: first.hand === null ? null : { ...first.hand, handId: 'later-hand' } } })));
    expect(screen.getByTestId('T-02.reopen')).toBeTruthy();
    expect(document.activeElement).toBe(other);
    other.remove();
  });
});
