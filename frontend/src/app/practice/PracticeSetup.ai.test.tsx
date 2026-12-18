// PR-01 AI bots (3-3 AC-13, US30 AC1·AC2, D-33-4 / M33-04): enabled only with a key; the provider is the first with a
// saved key in OpenAI -> Anthropic -> Gemini order and the model is its default; "Uses {provider} · {model} with your
// key"; the request carries BotSpec{engine:'llm', …} for every bot. No key: disabled + "Add an AI key".
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeAi } from '../testing/fake-ai';
import { renderI18n } from '../testing/render';
import { defaultChoice, PracticeSetup, practiceAi, practiceRequest, type PracticeChoice } from './PracticeSetup';

afterEach(cleanup);

describe('the first-provider rule (practiceAi)', () => {
  it.each([
    ['openai + gemini', { openai: 'sk-TEST-aaaaaaaaaaaa', gemini: 'AIza-TEST-bbbbbbbbbb' }, { provider: 'openai', model: 'gpt-5-mini', label: 'GPT-5 mini' }],
    ['anthropic + gemini', { anthropic: 'sk-ant-TEST-cccccccccc', gemini: 'AIza-TEST-bbbbbbbbbb' }, { provider: 'anthropic', model: 'claude-haiku-5-5', label: 'Claude Haiku 5.5' }],
    ['gemini only', { gemini: 'AIza-TEST-bbbbbbbbbb' }, { provider: 'gemini', model: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash' }],
    ['local only (no model list -> no AI)', { local: '' }, null],
    ['no key', {}, null],
  ] as const)('%s', (_, keys, expected) => {
    expect(practiceAi(fakeAi(keys))).toEqual(expected);
  });
});

describe('PR-01 Bot type', () => {
  const setup = (ai: ReturnType<typeof practiceAi>, lang: 'en' | 'ja' = 'en') => {
    const onStart = vi.fn<(c: PracticeChoice) => void>();
    const onAddKey = vi.fn();
    renderI18n(<PracticeSetup initial={defaultChoice(true, null)} busy={false} offlineReady onStart={onStart} ai={ai} onAddKey={onAddKey} />, lang);
    return { onStart, onAddKey };
  };

  it('with a key: AI bots -> "Uses Anthropic (Claude) · Claude Haiku 5.5 with your key"; the request is llm BotSpecs', async () => {
    const ai = practiceAi(fakeAi({ anthropic: 'sk-ant-TEST-cccccccccc' }));
    const { onStart } = setup(ai);
    expect(screen.queryByTestId('PR-01.aiUses')).toBeNull();
    await act(async () => fireEvent.click(screen.getByTestId('PR-01.kindAi')));
    expect(screen.getByTestId('PR-01.aiUses').textContent).toBe('Uses Anthropic (Claude) · Claude Haiku 5.5 with your key');
    fireEvent.click(screen.getByTestId('PR-01.dealIn'));
    const choice = onStart.mock.lastCall![0];
    expect(choice.kind).toBe('ai');
    const { bots, settings } = practiceRequest(choice, String, ai);
    expect(settings.seatCount).toBe(4);
    expect(bots).toEqual([
      { engine: 'llm', style: 'balanced', provider: 'anthropic', model: 'claude-haiku-5-5', label: 'Claude Haiku 5.5' },
      { engine: 'llm', style: 'balanced', provider: 'anthropic', model: 'claude-haiku-5-5', label: 'Claude Haiku 5.5 2' },
      { engine: 'llm', style: 'balanced', provider: 'anthropic', model: 'claude-haiku-5-5', label: 'Claude Haiku 5.5 3' },
    ]);
    expect(screen.queryByTestId('PR-01.addKey')).toBeNull();
  });

  it('ja: 「あなたのキーでOpenAI（GPT）・GPT-5 miniを使います」', async () => {
    setup(practiceAi(fakeAi({ openai: 'sk-TEST-aaaaaaaaaaaa' })), 'ja');
    await act(async () => fireEvent.click(screen.getByTestId('PR-01.kindAi')));
    expect(screen.getByTestId('PR-01.aiUses').textContent).toBe('あなたのキーでOpenAI（GPT）・GPT-5 miniを使います');
  });

  it('no key: "AI bots" is disabled, "Add an AI key" opens the key sheet; Deal me in stays house bots', () => {
    const { onStart, onAddKey } = setup(null);
    expect(screen.getByTestId('PR-01.kindAi').hasAttribute('disabled')).toBe(true);
    fireEvent.click(screen.getByTestId('PR-01.kindAi'));
    expect(screen.getByTestId('PR-01.kindHouse').getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByTestId('PR-01.addKey'));
    expect(onAddKey).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('PR-01.dealIn'));
    expect(practiceRequest(onStart.mock.lastCall![0], (n) => `House ${n}`, null).bots.every((b) => b.engine === 'rule')).toBe(true);
  });

  it('a remembered AI choice without a key now falls back to house bots', () => {
    const onStart = vi.fn<(c: PracticeChoice) => void>();
    renderI18n(<PracticeSetup initial={{ ...defaultChoice(true, null), kind: 'ai' }} busy={false} offlineReady onStart={onStart} ai={null} />);
    fireEvent.click(screen.getByTestId('PR-01.dealIn'));
    expect(onStart.mock.lastCall![0].kind).toBe('house');
  });
});
