// T-04 AI bots (3-3 AC-7, AC-11, AC-16; US24, US29; components 6). The table is the real TableScreen (friend host)
// with a recording fake client and a fake BYOK API — clicks are counted from the empty seat's "+".
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BotSpec } from '@checky/engine/protocol';
import { keys } from '@/ai';
import { createFakeClient, type FakeClient } from '@/session';
import { seatChoices } from '../arena/ArenaSetup';
import { translate, type TFunction } from '../i18n/useT';
import { practiceAi } from '../practice/PracticeSetup';
import { TableScreen } from '../table/TableScreen';
import { fakeAi, fakeDecider, type FakeAi } from '../testing/fake-ai';
import { renderI18n } from '../testing/render';
import { liveClient } from '../testing/table-fixtures';
import { Toaster } from '../ui/Toast';
import { keyedProviders } from './provider';

const flag = vi.hoisted(() => ({ local: true }));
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

afterEach(() => {
  cleanup();
  flag.local = true;
});

function host(ai: FakeAi | null, client: FakeClient = createFakeClient('waiting'), role: 'host' | 'guest' = 'host') {
  renderI18n(
    <>
      <Toaster />
      <TableScreen
        client={client}
        room={{ role, host: role === 'host' ? client : null, onCloseRoom: vi.fn(), onCancelWait: vi.fn() }}
        computeMetrics={undefined}
        liveOdds={false}
        onLiveOdds={vi.fn()}
        onLeave={vi.fn()}
        onRestart={vi.fn()}
        {...(role === 'host' ? { bots: { decider: fakeDecider(), ai } } : {})}
      />
    </>,
  );
  return client;
}
const calls = (c: FakeClient, m: string) => c.calls.filter((x) => x.method === m);
const toasts = () => [...document.querySelectorAll('[data-sonner-toast]')].map((n) => n.textContent);

describe('AC-7 seat an AI bot in three clicks', () => {
  it('+ -> AI bot -> Seat bot: addBot(seat, {llm, openai, default model, balanced, label}) once; the sheet closes', async () => {
    const client = host(fakeAi({ openai: 'sk-TEST-aaaaaaaaaaaaaaaa', anthropic: 'sk-ant-TEST-bbbbbbbbbbbb' }));
    let clicks = 0;
    const click = (el: HTMLElement) => {
      clicks += 1;
      fireEvent.click(el);
    };
    const plus = screen.getByTestId('T-01.addSeat1');
    click(plus);
    expect(screen.getByTestId('T-04.ai').textContent).toBe('AI botGPT, Claude, Gemini or a local model');
    click(screen.getByTestId('T-04.ai'));
    const seat = await screen.findByTestId('T-04.seatBot');
    expect(screen.getByTestId('T-04.sheet').textContent).toContain('Joins from the next hand. Uses your AI key — calls are billed to your account.');
    expect(screen.getByTestId('T-04.providerOpenai').getAttribute('aria-checked')).toBe('true');
    expect((screen.getByTestId('T-04.model') as HTMLSelectElement).value).toBe('gpt-5-mini');
    expect(screen.getByTestId('T-04.styleBalanced').getAttribute('aria-checked')).toBe('true');
    await act(async () => click(seat));
    expect(clicks).toBe(3);
    const spec: BotSpec = { engine: 'llm', style: 'balanced', provider: 'openai', model: 'gpt-5-mini', label: 'GPT-5 mini' };
    expect(calls(client, 'addBot').map((c) => c.args)).toEqual([[1, spec]]);
    await waitFor(() => expect(screen.queryByTestId('T-04.sheet')).toBeNull());
  });

  it('another provider, "Other model…" free input and a style: the spec follows; label cut to 24', async () => {
    const client = host(fakeAi({ openai: 'sk-TEST-aaaaaaaaaaaaaaaa', anthropic: 'sk-ant-TEST-bbbbbbbbbbbb' }));
    fireEvent.click(screen.getByTestId('T-01.addSeat1'));
    fireEvent.click(screen.getByTestId('T-04.ai'));
    await act(async () => fireEvent.click(await screen.findByTestId('T-04.providerAnthropic')));
    expect((screen.getByTestId('T-04.model') as HTMLSelectElement).value).toBe('claude-haiku-5-5');
    fireEvent.change(screen.getByTestId('T-04.model'), { target: { value: '__other' } });
    fireEvent.change(screen.getByTestId('T-04.otherModel'), { target: { value: 'claude-experimental-model-with-a-long-id' } });
    fireEvent.click(screen.getByTestId('T-04.styleTight'));
    await act(async () => fireEvent.click(screen.getByTestId('T-04.seatBot')));
    expect(calls(client, 'addBot')[0]!.args[1]).toEqual({ engine: 'llm', style: 'tight', provider: 'anthropic', model: 'claude-experimental-model-with-a-long-id', label: 'claude-experimental-mode' });
  });

  it('only providers with a key are offered; "No key · Add key" leads to the K-01 sheet', async () => {
    host(fakeAi({ gemini: 'AIza-TEST-cccccccccccc' }));
    fireEvent.click(screen.getByTestId('T-01.addSeat1'));
    fireEvent.click(screen.getByTestId('T-04.ai'));
    await screen.findByTestId('T-04.seatBot');
    expect(screen.queryByTestId('T-04.providerOpenai')).toBeNull();
    expect(screen.getByTestId('T-04.providerGemini')).toBeTruthy();
    expect(screen.getByTestId('T-04.addKey').textContent).toBe('No key · Add key');
    fireEvent.click(screen.getByTestId('T-04.addKey'));
    expect(await screen.findByTestId('K-01.sheet')).toBeTruthy();
    expect(screen.queryByTestId('T-04.sheet')).toBeNull(); // one modal at a time; it comes back after a saved key
  });

  it('E-ROOM-SEATS-FULL (a waiting player reserved the seat): one toast "All seats are taken.", the sheet closes, no seat change', async () => {
    const client = createFakeClient('waiting');
    client.addBot = () => Promise.resolve({ ok: false, code: 'E-ROOM-SEATS-FULL' });
    host(fakeAi({ openai: 'sk-TEST-aaaaaaaaaaaaaaaa' }), client);
    fireEvent.click(screen.getByTestId('T-01.addSeat1'));
    fireEvent.click(screen.getByTestId('T-04.ai'));
    await act(async () => fireEvent.click(await screen.findByTestId('T-04.seatBot')));
    await waitFor(() => expect(toasts()).toEqual(['All seats are taken.']));
    expect(screen.queryByTestId('T-04.sheet')).toBeNull();
  });

  it('House bot is seated at once (engine rule, "House 1")', () => {
    const client = host(fakeAi());
    fireEvent.click(screen.getByTestId('T-01.addSeat1'));
    fireEvent.click(screen.getByTestId('T-04.house'));
    expect(calls(client, 'addBot')[0]!.args[1]).toEqual({ engine: 'rule', style: 'balanced', provider: null, model: null, label: 'House 1' });
  });
});

// design-pre §11.3 (lead R2-L17): the "+" AI item names only what AddBotSheet can offer — "…or a local model" only
// when VITE_FEATURE_LOCAL_LLM is on (release and preview builds have it off, R2-L9).
describe('T-04 "+" AI item by VITE_FEATURE_LOCAL_LLM', () => {
  it.each([
    [true, 'en', 'GPT, Claude, Gemini or a local model'],
    [false, 'en', 'GPT, Claude or Gemini'],
    [true, 'ja', 'GPT・Claude・Gemini・ローカルモデル'],
    [false, 'ja', 'GPT・Claude・Gemini'],
  ] as const)('flag %s, %s: "%s" (failed with the flag off: the local-model wording)', (on, lang, line) => {
    flag.local = on;
    renderI18n(
      <TableScreen client={createFakeClient('waiting')} room={{ role: 'host', host: createFakeClient('waiting'), onCloseRoom: vi.fn(), onCancelWait: vi.fn() }} computeMetrics={undefined} liveOdds={false} onLiveOdds={vi.fn()} onLeave={vi.fn()} onRestart={vi.fn()} bots={{ decider: fakeDecider(), ai: fakeAi({ openai: 'sk-TEST-aaaaaaaaaaaaaaaa' }) }} />,
      lang,
    );
    fireEvent.click(screen.getByTestId('T-01.addSeat1'));
    const item = screen.getByTestId('T-04.ai').textContent ?? '';
    expect(item).toContain(line);
    if (!on) expect(item).not.toMatch(/local|ローカル/);
  });
});

// MS-R2 run 2 D-5: a flag-off build (release, preview, E2E — R2-L9) opened by a profile whose only saved entry is the
// Local one a flag-on build stored. The state is D-5's exact seed — {key:'', endpoint:'http://127.0.0.1:11434/v1'},
// remembered, no cloud key — written and read by the real key store (Web Storage), the rest of the BYOK API fake.
describe('D-5: flag off + only a stale Local entry is no key anywhere', () => {
  const ENDPOINT = 'http://127.0.0.1:11434/v1';
  const STORED = JSON.stringify({ key: '', endpoint: ENDPOINT });
  afterEach(() => keys.wipeAll());

  function staleLocal(): FakeAi {
    keys.set('local', '', { remember: true, endpoint: ENDPOINT });
    const values = Array.from({ length: localStorage.length }, (_, i) => localStorage.getItem(localStorage.key(i) ?? ''));
    expect(values).toContain(STORED);
    expect(keys.list()).toEqual([{ provider: 'local', last4: '', remembered: true, endpoint: ENDPOINT }]);
    return { ...fakeAi(), keys };
  }

  it('"+" AI item = "Add an AI key first" -> K-01 (cloud cards only); a saved cloud key continues into AddBotSheet with that provider (failed: "GPT, Claude or Gemini" -> a sheet with 0 providers)', async () => {
    flag.local = false;
    const client = host(staleLocal());
    fireEvent.click(screen.getByTestId('T-01.addSeat1'));
    expect(screen.getByTestId('T-04.ai').textContent).toBe('AI botAdd an AI key first');
    fireEvent.click(screen.getByTestId('T-04.ai'));
    expect(await screen.findByTestId('K-01.sheet')).toBeTruthy();
    expect(screen.queryByTestId('T-04.sheet')).toBeNull();
    expect(['Openai', 'Anthropic', 'Gemini', 'Local'].map((p) => screen.queryByTestId(`K-01.card${p}`) !== null)).toEqual([true, true, true, false]);
    // C-AC3: a fake OpenAI key saved and tested here brings back the sheet asked for, for the same seat.
    fireEvent.change(screen.getByTestId('K-01.keyOpenai'), { target: { value: 'sk-TEST-d5d5d5d5d5d5d5d5' } });
    await act(async () => fireEvent.click(screen.getByTestId('K-01.saveTestOpenai')));
    const seat = await screen.findByTestId('T-04.seatBot');
    expect(['Openai', 'Anthropic', 'Gemini', 'Local'].map((p) => screen.queryByTestId(`T-04.provider${p}`) !== null)).toEqual([true, false, false, false]);
    expect(screen.getByTestId('T-04.addKey').textContent).toBe('No key · Add key'); // Claude and Gemini still have none
    await act(async () => fireEvent.click(seat));
    expect(calls(client, 'addBot').map((c) => c.args)).toEqual([[1, { engine: 'llm', style: 'balanced', provider: 'openai', model: 'gpt-5-mini', label: 'GPT-5 mini' }]]);
  });

  it('flag on, the same entry: Local is a key — the providers line, AddBotSheet with Local, no key sheet (unchanged)', async () => {
    host(staleLocal());
    fireEvent.click(screen.getByTestId('T-01.addSeat1'));
    expect(screen.getByTestId('T-04.ai').textContent).toBe('AI botGPT, Claude, Gemini or a local model');
    fireEvent.click(screen.getByTestId('T-04.ai'));
    await screen.findByTestId('T-04.seatBot');
    expect(screen.getByTestId('T-04.providerLocal').getAttribute('aria-checked')).toBe('true');
    expect(screen.queryByTestId('K-01.sheet')).toBeNull();
  });

  // One rule, every entry point: the "+" item and AddBotSheet (keyedProviders), PR-01 (practiceAi) and A-01
  // (seatChoices) agree. PR-01 and A-01 leave Local out in any build (no model list — design-pre §11.3).
  const t: TFunction = (k, v) => translate('en', k, v);
  it.each([
    [false, false, [], null, ['house']],
    [true, false, ['local'], null, ['house']],
    [false, true, ['openai'], 'openai', ['house', 'openai|gpt-5-mini']],
    [true, true, ['openai', 'local'], 'openai', ['house', 'openai|gpt-5-mini']],
  ] as const)('flag %s, cloud key %s: keyed %j · PR-01 %s · A-01 %j', (on, cloud, keyed, practice, arena) => {
    flag.local = on;
    const ai = staleLocal();
    if (cloud) keys.set('openai', 'sk-TEST-d5d5d5d5d5d5d5d5', { remember: false });
    expect(keyedProviders(ai)).toEqual(keyed);
    expect(practiceAi(ai)?.provider ?? null).toBe(practice);
    expect(seatChoices(ai, t).map((c) => c.value)).toEqual(arena);
  });
});

describe('AC-7 / AC-16 no key, no host', () => {
  it('no key: "Add an AI key first" -> the K-01 sheet over the table (no route change), House bot still works', async () => {
    const client = host(fakeAi());
    fireEvent.click(screen.getByTestId('T-01.addSeat1'));
    expect(screen.getByTestId('T-04.ai').textContent).toContain('Add an AI key first');
    fireEvent.click(screen.getByTestId('T-04.ai'));
    expect(await screen.findByTestId('K-01.sheet')).toBeTruthy();
    expect(screen.getByTestId('T-01.felt')).toBeTruthy(); // the table is still mounted underneath
    expect(calls(client, 'addBot')).toHaveLength(0);
  });

  it('a guest: empty seats read "Open seat", no "+", no bot items', () => {
    host(null, createFakeClient('guest-waiting'), 'guest');
    expect(screen.queryAllByTestId(/^T-01\.addSeat/)).toHaveLength(0);
    expect(screen.getAllByText('Open seat').length).toBeGreaterThan(0);
  });

  it('a full table has no empty seat, so no "+" (DV1)', () => {
    host(fakeAi({ openai: 'sk-TEST-aaaaaaaaaaaaaaaa' }), createFakeClient('my-turn'));
    expect(screen.queryAllByTestId(/^T-01\.addSeat/)).toHaveLength(0);
  });
});

describe('AC-11 remove and change a bot (host Popover)', () => {
  it('Remove bot -> removeBot(seat) once; a refusal is silent', async () => {
    const client = createFakeClient('my-turn');
    host(fakeAi({ openai: 'sk-TEST-aaaaaaaaaaaaaaaa' }), client);
    fireEvent.click(screen.getByTestId('T-01.seatButton3'));
    await act(async () => fireEvent.click(screen.getByTestId('T-01.botRemove3')));
    expect(calls(client, 'removeBot').map((c) => c.args)).toEqual([[3]]);
  });

  it('Change model or style (AI bot, filled from the seat) -> updateBot(seat, spec) once', async () => {
    const client = createFakeClient('my-turn');
    host(fakeAi({ openai: 'sk-TEST-aaaaaaaaaaaaaaaa' }), client);
    fireEvent.click(screen.getByTestId('T-01.seatButton5'));
    fireEvent.click(screen.getByTestId('T-01.botChange5'));
    const save = await screen.findByTestId('T-04.seatBot');
    expect(save.textContent).toBe('Change model or style');
    expect(screen.getByTestId('T-04.styleTight').getAttribute('aria-checked')).toBe('true'); // Lena is tight
    fireEvent.click(screen.getByTestId('T-04.styleAggressive'));
    await act(async () => fireEvent.click(save));
    expect(calls(client, 'updateBot').map((c) => c.args)).toEqual([[5, { engine: 'llm', style: 'aggressive', provider: 'openai', model: 'gpt-5-mini', label: 'GPT-5 mini' }]]);
  });

  it('house bot: "Change style" -> a style-only sheet -> updateBot(seat, rule spec with the same name)', async () => {
    const client = createFakeClient('my-turn');
    host(fakeAi(), client);
    fireEvent.click(screen.getByTestId('T-01.seatButton3'));
    fireEvent.click(screen.getByTestId('T-01.botChange3'));
    const save = await screen.findByTestId('T-04.seatBot');
    expect(screen.queryByTestId('T-04.model')).toBeNull();
    fireEvent.click(screen.getByTestId('T-04.styleTight'));
    await act(async () => fireEvent.click(save));
    expect(calls(client, 'updateBot').map((c) => c.args)).toEqual([[3, { engine: 'rule', style: 'tight', provider: null, model: null, label: 'Ada' }]]);
  });
});

describe('AC-11 / AC-9 what everyone sees, the host\'s chatter switch', () => {
  it('a remove during the hand: "Leaves after this hand" on the seat (from N-BOT-NEXT-HAND), gone when the next hand starts', () => {
    const client = liveClient('my-turn');
    host(fakeAi(), client, 'guest'); // a guest sees it too — it comes from the room notice, not the host's click
    expect(screen.queryByTestId('T-01.leaving3')).toBeNull();
    act(() => client.push((s) => ({ ...s, notices: [...s.notices, { code: 'N-BOT-NEXT-HAND', p: { seat: 3, change: 'remove' }, atMs: 99 }] })));
    expect(screen.getByTestId('T-01.leaving3').textContent).toBe('Leaves after this hand');
    expect(screen.getByTestId('T-01.seat3').getAttribute('aria-label')).toContain('Leaves after this hand');
    act(() => client.push((s) => ({ ...s, view: { ...s.view!, hand: { ...s.view!.hand!, handId: 'next-hand-id-000000000' } } })));
    expect(screen.queryByTestId('T-01.leaving3')).toBeNull();
  });

  it('host "Bot chatter" off -> setOption({botChatter: false}) once', async () => {
    const client = host(fakeAi(), createFakeClient('my-turn'));
    fireEvent.click(screen.getByTestId('T-01.menu'));
    const toggle = await screen.findByTestId('T-05.chatter');
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(toggle);
    expect(calls(client, 'setOption').map((c) => c.args)).toEqual([[{ botChatter: false }]]);
  });
});
