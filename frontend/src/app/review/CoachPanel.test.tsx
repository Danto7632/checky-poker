// Story 4-3 AC-4 (US34, SS22, FS-HIS-4) + w5-r3-design-pre §4 (coaching candidates = the D-5 rule minus Local, focus
// after a key is saved) + §7.5 (saved coaching keeps its language).
//   results   ok (+ a filtered sentence) · hiddenAll · E-COACH-MOSTLY-FILTERED · E-LLM-* — each in en and ja; the
//             numbers above are untouched in every case (they are not this panel's)
//   storing   a success is handed over once (V-02 -> hands.attachCoaching); reopening shows it with no call
//   keys      none -> the key link; flag on + only Local -> the same (Local has no model); {local, gemini} -> Gemini;
//             saving a key in the K-01 sheet -> "Explain with …" has focus, and no call is made by itself
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HandRecordV1 } from '@checky/engine/record';
import { practiceRecords } from '../../../../packages/engine/test/helpers/records';
import { regressionRecords } from '../../../../packages/engine/test/helpers/regression';
import HistoryRoute from '../history/HistoryRoute';
import { fakeAi } from '../testing/fake-ai';
import { renderI18n, renderRoutes, servicesWith } from '../testing/render';
import { recordSet } from '../testing/review-fixtures';
import { MC } from '../testing/screens';
import { installDomShims } from '../testing/setup-dom';
import { CoachPanel } from './CoachPanel';
import { myDecisions } from './record';
import type { CoachResult, ReviewServices } from './services';

const flag = vi.hoisted(() => ({ local: false }));
vi.mock('@/config', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/config')>();
  return {
    ...real,
    flags: {
      ...real.flags,
      get FEATURE_LOCAL_LLM() {
        return flag.local;
      },
    },
  };
});
const review = vi.hoisted(() => ({ current: null as unknown }));
vi.mock('./load', () => ({ loadReviewServices: () => Promise.resolve(review.current) }));

installDomShims();
afterEach(() => {
  cleanup();
  flag.local = false;
});
const R = recordSet(() => practiceRecords(60, 'andrew-r3'), () => regressionRecords('andrew-r3'));
const record = R.practice(0);
const mine = myDecisions(record);

function svc(result: CoachResult | Promise<CoachResult>, keys: Record<string, string> = { openai: 'sk-TEST-aaaaaaaaaaaaaaaa' }): ReviewServices & { coach: ReturnType<typeof vi.fn> } {
  return { computeMetricsAt: () => Promise.resolve(MC), coach: vi.fn(() => Promise.resolve(result)), ai: fakeAi(keys) };
}

const XSS = '<img src=x onerror=alert(1)> **bold** — call with 24% vs 29% needed.';

describe.each(['en', 'ja'] as const)('results (%s)', (lang) => {
  const T = {
    en: { cta: 'Explain with GPT', filtered: "Some sentences had numbers that didn't match the calculation, so we removed them.", mostly: "The explanation didn't match the numbers, so we hid it. Try again.", fail: "Couldn't get an explanation from GPT. The numbers above aren't affected.", retry: 'Try again' },
    ja: { cta: 'GPTで説明', filtered: '計算と合わない数字を含む文を省きました。', mostly: '説明が計算結果と合わなかったため表示しませんでした。もう一度お試しください。', fail: 'GPTから説明を受け取れませんでした。上の数字には影響ありません。', retry: 'もう一度試す' },
  }[lang];

  it('ok: plain-text paragraphs per decision + the filtered line; handed over once with this language', async () => {
    const s = svc({ items: [{ actionIndex: mine[0]!.i, text: XSS, filtered: 1 }], hiddenAll: false });
    const onCoached = vi.fn();
    renderI18n(<CoachPanel record={record} services={s} onCoached={onCoached} screen="V-02" />, lang);
    fireEvent.click(screen.getByRole('button', { name: T.cta }));
    expect(screen.getByTestId('V-02.coachLoading')).toBeTruthy();
    await screen.findByTestId('V-02.coachItems');
    expect(s.coach).toHaveBeenCalledWith(record, { provider: 'openai', model: 'gpt-5-mini', lang });
    expect(screen.getByText(XSS)).toBeTruthy(); // a text node: no <img>, no markdown
    expect(document.querySelector('[data-testid="V-02.coachItems"] img')).toBeNull();
    expect(screen.getByText(T.filtered)).toBeTruthy();
    expect(onCoached).toHaveBeenCalledTimes(1);
    expect(onCoached.mock.calls[0]![0]).toMatchObject({ lang, provider: 'openai', model: 'gpt-5-mini', items: [{ actionIndex: mine[0]!.i, text: XSS, filtered: 1 }] });
  });

  it.each([
    ['hiddenAll', { items: [], hiddenAll: true } as unknown as CoachResult],
    ['E-COACH-MOSTLY-FILTERED', { code: 'E-COACH-MOSTLY-FILTERED' } as CoachResult],
  ])('%s -> "didn\'t match the numbers" + Try again, nothing stored', async (_, result) => {
    const s = svc(result);
    const onCoached = vi.fn();
    renderI18n(<CoachPanel record={record} services={s} onCoached={onCoached} screen="V-02" />, lang);
    fireEvent.click(screen.getByRole('button', { name: T.cta }));
    expect((await screen.findByTestId('V-02.coachMostly')).textContent).toContain(T.mostly);
    expect(onCoached).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: T.retry }));
    expect(s.coach).toHaveBeenCalledTimes(2);
  });

  it('E-LLM-* -> "Couldn\'t get an explanation from GPT…" + Try again; a rejection reads the same', async () => {
    const s = svc({ code: 'E-LLM-RATE' });
    renderI18n(<CoachPanel record={record} services={s} screen="V-02" />, lang);
    fireEvent.click(screen.getByRole('button', { name: T.cta }));
    expect((await screen.findByTestId('V-02.coachFail')).textContent).toContain(T.fail);
    s.coach.mockImplementationOnce(() => Promise.reject(new Error('boom')));
    fireEvent.click(screen.getByRole('button', { name: T.retry }));
    await waitFor(() => expect(s.coach).toHaveBeenCalledTimes(2));
    expect((await screen.findByTestId('V-02.coachFail')).textContent).toContain(T.fail);
  });
});

describe('stored coaching (US34 AC5, design-pre §7.5)', () => {
  it('V-02: success -> hands.attachCoaching once; reopening shows it at once, lang-tagged, with no call', async () => {
    const s = svc({ items: [{ actionIndex: mine[0]!.i, text: 'Calling was fine.', filtered: 0 }], hiddenAll: false });
    review.current = s;
    window.matchMedia = ((q: string) => ({ matches: q.includes('1024'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia;
    const made = servicesWith();
    const rec = { ...record, id: 'coach-store-1', handId: 'coach-store-1' };
    await made.storage.hands.put(rec);
    const attach = vi.spyOn(made.storage.hands, 'attachCoaching');
    const routes = [{ path: '/history', element: <HistoryRoute /> }];
    const first = renderRoutes(routes, '/history#h=coach-store-1', made);
    fireEvent.click(await screen.findByRole('button', { name: 'Explain with GPT' }));
    await screen.findByText('Calling was fine.');
    expect(attach).toHaveBeenCalledTimes(1);
    expect(attach.mock.calls[0]![0]).toBe('coach-store-1');
    first.unmount();
    s.coach.mockClear();
    renderRoutes(routes, '/history#h=coach-store-1', made);
    const text = await screen.findByText('Calling was fine.');
    expect(text.closest('[lang]')?.getAttribute('lang')).toBe('en');
    expect(s.coach).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('a ja coaching under the en UI keeps lang="ja" on its text', () => {
    const coached: HandRecordV1 = { ...record, coaching: { lang: 'ja', provider: 'anthropic', model: 'claude-haiku-5-5', createdAt: '2026-12-18T00:00:00.000Z', items: [{ actionIndex: mine[0]!.i, text: 'コールは妥当です。', filtered: 0 }] } };
    const s = svc({ items: [], hiddenAll: false });
    renderI18n(<CoachPanel record={coached} services={s} screen="V-02" />);
    expect(screen.getByText('コールは妥当です。').closest('[lang]')?.getAttribute('lang')).toBe('ja');
    expect(s.coach).not.toHaveBeenCalled();
  });
});

describe('which provider coaches (D-43-9, design-pre §4 — Local never)', () => {
  it('no key: the key link, no call', () => {
    const s = svc({ items: [], hiddenAll: false }, {});
    renderI18n(<CoachPanel record={record} services={s} screen="V-02" />);
    expect(screen.getByTestId('V-02.coachNoKey').textContent).toBe('Add an AI key to get explanations.');
    expect(s.coach).not.toHaveBeenCalled();
  });

  it('flag on and only a Local entry: still the key link (Local has no model to coach with)', () => {
    flag.local = true;
    const s = svc({ items: [], hiddenAll: false }, { local: '' });
    renderI18n(<CoachPanel record={record} services={s} screen="V-02" />);
    expect(screen.getByTestId('V-02.coachNoKey')).toBeTruthy();
  });

  it('Local never coaches, even if a model list ever gave it a default (the rule, not today\'s empty list)', () => {
    flag.local = true;
    const s = svc({ items: [], hiddenAll: false }, { local: '' });
    const list = s.ai.models.list;
    s.ai.models.list = vi.fn((p: Parameters<typeof list>[0]) => (p === 'local' ? [{ id: 'qwen3:8b', label: 'Qwen3 8B', default: true }] : list(p))) as typeof list;
    renderI18n(<CoachPanel record={record} services={s} screen="V-02" />);
    expect(screen.getByTestId('V-02.coachNoKey')).toBeTruthy();
  });

  it('{local, gemini}: Gemini with its default model', async () => {
    flag.local = true;
    const s = svc({ items: [], hiddenAll: false }, { local: '', gemini: 'AIzaTEST-cccccccccccc' });
    renderI18n(<CoachPanel record={record} services={s} screen="V-02" />);
    fireEvent.click(screen.getByRole('button', { name: 'Explain with Gemini' }));
    await waitFor(() => expect(s.coach).toHaveBeenCalledWith(record, { provider: 'gemini', model: 'gemini-3.8-flash', lang: 'en' }));
  });

  it('saving a key in the K-01 sheet: the sheet closes, focus lands on "Explain with GPT", no call by itself', async () => {
    const s = svc({ items: [], hiddenAll: false }, {});
    renderI18n(<CoachPanel record={record} services={s} screen="V-02" />);
    fireEvent.click(screen.getByTestId('V-02.coachNoKey'));
    fireEvent.change(await screen.findByTestId('K-01.keyOpenai'), { target: { value: 'sk-TEST-bbbbbbbbbbbbbbbb' } });
    await act(async () => fireEvent.click(screen.getByTestId('K-01.saveTestOpenai')));
    await waitFor(() => expect(screen.queryByTestId('K-01.sheet')).toBeNull());
    const cta = await screen.findByRole('button', { name: 'Explain with GPT' });
    await waitFor(() => expect(document.activeElement).toBe(cta));
    expect(s.coach).not.toHaveBeenCalled();
  });

  // Thomas 4-3 m-4 N3: "E-LLM-NO-KEY -> the key link" (the key went away between the list and the call — e.g. another
  // tab deleted everything): the link to add one, not "Couldn't get an explanation".
  it('E-LLM-NO-KEY (the key is gone by the time of the call): the key link, not the failure banner', async () => {
    const s = svc({ code: 'E-LLM-NO-KEY' });
    const ai = s.ai as ReturnType<typeof fakeAi>;
    s.coach.mockImplementationOnce(() => {
      ai.saved.clear();
      return Promise.resolve({ code: 'E-LLM-NO-KEY' });
    });
    renderI18n(<CoachPanel record={record} services={s} screen="V-02" />);
    fireEvent.click(screen.getByRole('button', { name: 'Explain with GPT' }));
    expect(await screen.findByTestId('V-02.coachNoKey')).toBeTruthy();
    expect(screen.queryByTestId('V-02.coachFail')).toBeNull();
  });

  // Thomas 4-3 m-4 T5: SH-02 asks by itself once per press of "Get an AI verdict" — an answer that puts the panel back
  // to idle (E-LLM-NO-KEY) must not start a second paid request on its own.
  it('SH-02 auto request: one call even when the answer puts the panel back to idle', async () => {
    const s = svc({ code: 'E-LLM-NO-KEY' });
    renderI18n(<CoachPanel record={record} services={s} focus={mine.map((a) => a.i)} autoRequest screen="SH-02" />);
    await waitFor(() => expect(s.coach).toHaveBeenCalledTimes(1));
    await act(async () => new Promise((ok) => setTimeout(ok, 30)));
    expect(s.coach).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Explain with GPT' })).toBeTruthy(); // a new press is the user's choice
  });

  it('SH-02 verdict press with a key: one request with focus = Hero decisions', async () => {
    const s = svc({ items: [], hiddenAll: false });
    renderI18n(<CoachPanel record={record} services={s} focus={mine.map((a) => a.i)} autoRequest screen="SH-02" />);
    await waitFor(() => expect(s.coach).toHaveBeenCalledTimes(1));
    expect(s.coach).toHaveBeenCalledWith(record, { provider: 'openai', model: 'gpt-5-mini', lang: 'en', focus: mine.map((a) => a.i) });
  });
});

// Lead R3-L6 + w5-r3-design-pre §12.4: one request covers at most the first decisions (coach's cap, or fewer for a long
// log — Stephen RC3-D3). The answer says so in `limited` and the ok state shows coach.capped with {n} = covered, an
// info line above the filtered one. A stored coaching keeps no `limited`, so reopening counts from the record: the
// decisions up to the last one the text explains. Not in loading / fail / mostly / no-key states.
describe('a long hand: "…covers only the first {n} decisions" (R3-L6)', () => {
  // A record with `n` decisions of mine (CoachPanel reads only the log here; nothing is replayed).
  const mineAt = mine.find((a) => a.type !== 'fold') ?? mine[0]!;
  const long = (n: number): HandRecordV1 => ({ ...record, actions: Array.from({ length: n }, (_, k) => ({ ...mineAt, i: k, type: 'call' as const })) });
  const items = (upTo: number) => Array.from({ length: upTo }, (_, k) => ({ actionIndex: k, text: `Decision ${k + 1} was fine.`, filtered: 0 }));

  it.each([
    ['en', 'This hand is long, so the explanation covers only the first 40 decisions.'],
    ['ja', '長いハンドのため、説明は最初の40回の判断だけが対象です。'],
  ] as const)('%s: limited {40, 41} -> the line, above the items', async (lang, text) => {
    const rec = long(41);
    const s = svc({ items: items(40), hiddenAll: false, limited: { covered: 40, total: 41 } });
    renderI18n(<CoachPanel record={rec} services={s} screen="V-02" />, lang);
    fireEvent.click(screen.getByTestId('V-02.coachCta'));
    const line = await screen.findByTestId('V-02.coachCapped');
    expect(line.textContent).toBe(text);
    expect(line.getAttribute('role')).toBe('status'); // info banner
    expect(line.compareDocumentPosition(screen.getByTestId('V-02.coachItems')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('{n} is what the answer covered, not a fixed cap (a long log can make it fewer than 40)', async () => {
    const s = svc({ items: items(23), hiddenAll: false, limited: { covered: 23, total: 30 } });
    renderI18n(<CoachPanel record={long(30)} services={s} screen="SH-02" />);
    fireEvent.click(screen.getByTestId('SH-02.coachCta'));
    expect((await screen.findByTestId('SH-02.coachCapped')).textContent).toBe('This hand is long, so the explanation covers only the first 23 decisions.');
  });

  it('no `limited` in the answer: no line, even if the model explained fewer decisions than asked', async () => {
    const s = svc({ items: items(5), hiddenAll: false });
    renderI18n(<CoachPanel record={long(8)} services={s} screen="V-02" />);
    fireEvent.click(screen.getByTestId('V-02.coachCta'));
    await screen.findByTestId('V-02.coachItems');
    expect(screen.queryByTestId('V-02.coachCapped')).toBeNull();
  });

  it('with filtered sentences: the range line first, then the filtered line', async () => {
    const s = svc({ items: items(40).map((i, k) => (k === 0 ? { ...i, filtered: 1 } : i)), hiddenAll: false, limited: { covered: 40, total: 45 } });
    renderI18n(<CoachPanel record={long(45)} services={s} screen="V-02" />);
    fireEvent.click(screen.getByTestId('V-02.coachCta'));
    const capped = await screen.findByTestId('V-02.coachCapped');
    expect(capped.compareDocumentPosition(screen.getByTestId('V-02.coachFiltered')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('reopening a stored coaching of that hand: the same line, counted from the record; Try again keeps the range', async () => {
    const rec: HandRecordV1 = { ...long(41), coaching: { lang: 'en', provider: 'openai', model: 'gpt-5-mini', createdAt: '2026-12-19T00:00:00.000Z', items: items(40) } };
    const s = svc({ items: items(40), hiddenAll: false, limited: { covered: 40, total: 41 } });
    renderI18n(<CoachPanel record={rec} services={s} screen="V-02" />);
    expect(screen.getByTestId('V-02.coachCapped').textContent).toBe('This hand is long, so the explanation covers only the first 40 decisions.');
    expect(s.coach).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.queryByTestId('V-02.coachCapped')).toBeNull(); // loading
    expect((await screen.findByTestId('V-02.coachCapped')).textContent).toContain('first 40 decisions');
  });

  // Thomas 4-3 r2 N-5: the reopened count comes from the stored items, not from a cap — 23 of 30 says 23.
  it('reopening a stored coaching that covered fewer than 40 (23 of 30): "first 23", read from the record', () => {
    const rec: HandRecordV1 = { ...long(30), coaching: { lang: 'en', provider: 'openai', model: 'gpt-5-mini', createdAt: '2026-12-19T00:00:00.000Z', items: items(23) } };
    renderI18n(<CoachPanel record={rec} services={svc({ items: [], hiddenAll: false })} screen="V-02" />);
    expect(screen.getByTestId('V-02.coachCapped').textContent).toBe('This hand is long, so the explanation covers only the first 23 decisions.');
  });

  it('a stored coaching that explains every decision: no line', () => {
    const rec: HandRecordV1 = { ...long(40), coaching: { lang: 'en', provider: 'openai', model: 'gpt-5-mini', createdAt: '2026-12-19T00:00:00.000Z', items: items(40) } };
    renderI18n(<CoachPanel record={rec} services={svc({ items: [], hiddenAll: false })} screen="V-02" />);
    expect(screen.getByTestId('V-02.coachItems')).toBeTruthy();
    expect(screen.queryByTestId('V-02.coachCapped')).toBeNull();
  });

  it.each([
    ['fail', { code: 'E-LLM-RATE' } as CoachResult, 'V-02.coachFail'],
    ['mostly', { code: 'E-COACH-MOSTLY-FILTERED' } as CoachResult, 'V-02.coachMostly'],
  ])('%s: no range line', async (_, result, shown) => {
    renderI18n(<CoachPanel record={long(41)} services={svc(result)} screen="V-02" />);
    fireEvent.click(screen.getByTestId('V-02.coachCta'));
    await screen.findByTestId(shown);
    expect(screen.queryByTestId('V-02.coachCapped')).toBeNull();
  });
});
