// K-01 ProviderKeyCard (3-3 AC-1·2·3·4; US21, US22, SS18, SS19; D-33-6, D-33-9, RG1-V-02). The BYOK API is a fake
// with obviously fake keys (no provider is ever called — project-context section 10).
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ProviderId } from '@checky/engine/protocol';
import type { TestConnectionResult } from '@/ai';
import { fakeAi, type FakeAi } from '../testing/fake-ai';
import { renderI18n } from '../testing/render';
import { KEY_PAGES } from './external-links';
import { KeysSheet } from './KeysSection';
import { ProviderKeyCard, tid } from './ProviderKeyCard';

afterEach(cleanup);

const KEY = 'sk-TEST-0123456789abcdefWXYZ';
function card(provider: ProviderId = 'openai', ai: FakeAi = fakeAi(), lang: 'en' | 'ja' = 'en') {
  const initial = ai.keys.list().find((k) => k.provider === provider) ?? null;
  renderI18n(<ProviderKeyCard provider={provider} ai={ai} initial={initial} />, lang);
  return ai;
}
const el = (base: string, provider: ProviderId = 'openai') => screen.getByTestId(tid(base, provider));
async function saveAndTest(key: string, provider: ProviderId = 'openai') {
  const input = el('K-01.key', provider) as HTMLInputElement;
  fireEvent.change(input, { target: { value: key } });
  await act(async () => fireEvent.click(el('K-01.saveTest', provider)));
}

describe('AC-1 input, masking, last 4', () => {
  it('password field with Show/Hide; Remember off by default (DV26); save -> keys.set once {remember:false}, field emptied, only "•••• WXYZ" + "This tab only"', async () => {
    const ai = card();
    const input = el('K-01.key') as HTMLInputElement;
    expect(input.type).toBe('password');
    expect(input.getAttribute('autocomplete')).toBe('off');
    expect(input.getAttribute('spellcheck')).toBe('false');
    fireEvent.click(screen.getByLabelText('Show key'));
    expect((el('K-01.key') as HTMLInputElement).type).toBe('text');
    fireEvent.click(screen.getByLabelText('Hide key'));
    expect((el('K-01.key') as HTMLInputElement).type).toBe('password');
    expect(el('K-01.remember').getAttribute('aria-checked')).toBe('false');
    await saveAndTest(KEY);
    expect(ai.keys.set).toHaveBeenCalledTimes(1);
    expect(ai.keys.set).toHaveBeenCalledWith('openai', KEY, { remember: false });
    expect(screen.queryByTestId(tid('K-01.key', 'openai'))).toBeNull(); // the field is gone once saved: "Replace key"
    expect(el('K-01.last4').textContent).toBe('•••• WXYZ');
    expect(el('K-01.tabOnly').textContent).toBe('This tab only');
    expect(document.body.textContent).not.toContain('0123456789');
    expect(screen.getByTestId(tid('K-01.replace', 'openai'))).toBeTruthy();
  });

  it('a saved key on mount starts as "Saved" with the hint and Test connection — never "Connected" before a test', () => {
    card('openai', fakeAi({ openai: KEY }));
    expect(el('K-01.status').textContent).toBe('Saved');
    expect(document.body.textContent).toContain('Not tested since this page opened.');
    expect(el('K-01.test').textContent).toBe('Test connection');
    expect(document.body.textContent).not.toContain('Connected');
  });

  it('Remember on -> keys.set {remember:true}; no "This tab only"', async () => {
    const ai = card();
    fireEvent.click(el('K-01.remember'));
    expect(document.body.textContent).toContain('Kept until you delete it.');
    await saveAndTest(KEY);
    expect(ai.keys.set).toHaveBeenCalledWith('openai', KEY, { remember: true });
    expect(screen.queryByTestId(tid('K-01.tabOnly', 'openai'))).toBeNull();
  });
});

describe('AC-2 notices and links', () => {
  it.each(['en', 'ja'] as const)('the three notices are always there (%s); Get a key = the allow-listed page, new tab, noopener noreferrer', (lang) => {
    renderI18n(<KeysSheet open onOpenChange={() => undefined} ai={fakeAi()} />, lang);
    const notices = screen.getByTestId('K-01.notices').textContent;
    const expected = lang === 'en' ? ['Stored only in this browser.', 'Sent only to the provider you choose.', 'Usage is billed to your own account.'] : ['このブラウザにだけ保存されます。', '選んだプロバイダーにだけ送信されます。', '利用料金はあなたのアカウントに請求されます。'];
    for (const n of expected) expect(notices).toContain(n);
    for (const p of ['openai', 'anthropic', 'gemini'] as const) {
      const a = screen.getByTestId(tid('K-01.get', p));
      expect(a.getAttribute('href')).toBe(KEY_PAGES[p]);
      expect(a.getAttribute('target')).toBe('_blank');
      expect(a.getAttribute('rel')).toBe('noopener noreferrer');
      expect(a.querySelector('svg[aria-hidden="true"]')).not.toBeNull(); // the external-link icon
    }
    expect(KEY_PAGES).toEqual({ openai: 'https://platform.openai.com/api-keys', anthropic: 'https://platform.claude.com/settings/keys', gemini: 'https://aistudio.google.com/apikey' });
  });

  it('Anthropic shows "When you create the key, choose a specific workspace." under Get a key', () => {
    card('anthropic');
    expect(screen.getByTestId('K-01.tipAnthropic').textContent).toBe('When you create the key, choose a specific workspace.');
  });
});

// AC-3: one result line per outcome, the status badge, en and ja.
const RESULTS: [string, TestConnectionResult, string, string, 'Connected' | "Didn't connect"][] = [
  ['ok', { ok: true, latencyMs: 1234 }, 'Connected · answered in 1,234 ms', '接続しました・1,234ミリ秒で応答', 'Connected'],
  ['E-LLM-AUTH', { ok: false, code: 'E-LLM-AUTH' }, 'That key was rejected. Check that you copied the whole key.', 'キーが拒否されました。キー全体をコピーしたか確認してください。', "Didn't connect"],
  ['E-LLM-FORBIDDEN', { ok: false, code: 'E-LLM-FORBIDDEN' }, "This key can't use this model. Check model access or your region in the provider console.", 'このキーではこのモデルを使えません。プロバイダーのコンソールでモデルの利用権限や地域を確認してください。', "Didn't connect"],
  ['E-LLM-RATE', { ok: false, code: 'E-LLM-RATE' }, 'The provider reports a usage limit or billing problem. Check your provider console.', '利用上限または支払いの問題が報告されました。プロバイダーのコンソールを確認してください。', "Didn't connect"],
  ['E-LLM-SERVER', { ok: false, code: 'E-LLM-SERVER' }, 'The provider is having problems. Try again in a few minutes.', 'プロバイダー側で問題が起きています。数分後にもう一度お試しください。', "Didn't connect"],
  ['E-LLM-NETWORK', { ok: false, code: 'E-LLM-NETWORK' }, "Couldn't reach the provider. Check your connection or blocker extensions.", 'プロバイダーに接続できませんでした。ネット接続やブロッカー拡張機能を確認してください。', "Didn't connect"],
  ['E-LLM-TIMEOUT', { ok: false, code: 'E-LLM-TIMEOUT' }, 'The provider took more than 10 seconds to answer.', 'プロバイダーの応答に10秒以上かかりました。', "Didn't connect"],
  ['E-LLM-LOCAL-BLOCKED', { ok: false, code: 'E-LLM-LOCAL-BLOCKED' }, 'The browser or Ollama blocked the request. Check both steps above.', 'ブラウザまたはOllamaがリクエストをブロックしました。上の2つの手順を確認してください。', "Didn't connect"],
  ['FORBIDDEN + anthropic_workspace', { ok: false, code: 'E-LLM-FORBIDDEN', hint: 'anthropic_workspace' }, "This key isn't scoped to a workspace. In the Claude Console, create a key for a specific workspace, then paste it here.", 'このキーはワークスペースが指定されていません。Claude Console でワークスペースを指定してキーを作成し、ここに貼り付けてください。', "Didn't connect"],
];

describe('AC-3 connection test result -> one line', () => {
  it.each(RESULTS)('%s (en + ja)', async (_, result, en, ja, status) => {
    for (const lang of ['en', 'ja'] as const) {
      const ai = fakeAi();
      ai.nextTest = result;
      card('openai', ai, lang);
      await saveAndTest(KEY);
      const line = el('K-01.result');
      expect(line.textContent).toBe(lang === 'en' ? en : ja);
      expect(line.getAttribute('role')).toBe('status');
      if (lang === 'en') expect(el('K-01.status').textContent).toBe(status);
      expect(ai.testConnection).toHaveBeenCalledWith('openai', 'gpt-5-mini'); // the default model
      if (result.ok === false && result.hint === 'anthropic_workspace') expect(line.textContent).not.toContain("can't use this model");
      cleanup();
    }
  });

  it('keys.set E-KEY-STORAGE: "won\'t let us save" + "This tab only", and the test still runs (en + ja)', async () => {
    for (const lang of ['en', 'ja'] as const) {
      const ai = fakeAi();
      ai.storageFails = true;
      card('openai', ai, lang);
      await saveAndTest(KEY);
      expect(el('K-01.result').textContent).toContain(lang === 'en' ? "This browser won't let us save the key. It works until you close this tab." : 'このブラウザではキーを保存できません。このタブを閉じるまでは使えます。');
      expect(el('K-01.tabOnly')).toBeTruthy();
      expect(ai.testConnection).toHaveBeenCalledTimes(1);
      cleanup();
    }
  });

  it('while testing: "Testing…" and busy; then the line', async () => {
    const ai = fakeAi();
    let resolve: (r: TestConnectionResult) => void = () => undefined;
    (ai.testConnection as unknown as { mockImplementation: (f: () => Promise<TestConnectionResult>) => void }).mockImplementation(() => new Promise((r) => (resolve = r)));
    card('openai', ai);
    await saveAndTest(KEY);
    expect(el('K-01.test').textContent).toBe('Testing…');
    expect(el('K-01.test').getAttribute('aria-busy')).toBe('true');
    await act(async () => resolve({ ok: true, latencyMs: 80 }));
    expect(el('K-01.test').textContent).toBe('Test connection');
    expect(el('K-01.status').textContent).toBe('Connected');
  });
});

describe('AC-4 delete and replace', () => {
  it('Delete key… -> alertdialog with Cancel focused -> Delete key: keys.remove once, card "Not set"', async () => {
    const ai = card('openai', fakeAi({ openai: KEY }));
    fireEvent.click(el('K-01.delete'));
    const dialog = await screen.findByTestId(tid('K-01.deleteDialog', 'openai'));
    expect(dialog.getAttribute('role')).toBe('alertdialog');
    expect(dialog.textContent).toContain('Delete your OpenAI (GPT) key from this browser?');
    expect(document.activeElement?.textContent).toBe('Cancel');
    fireEvent.click(screen.getByText('Cancel'));
    expect(ai.keys.remove).not.toHaveBeenCalled();
    fireEvent.click(el('K-01.delete'));
    await act(async () => fireEvent.click((await screen.findByTestId(tid('K-01.deleteDialog', 'openai'))).querySelectorAll('button')[1]!));
    expect(ai.keys.remove).toHaveBeenCalledTimes(1);
    expect(ai.keys.remove).toHaveBeenCalledWith('openai');
    expect(el('K-01.status').textContent).toBe('Not set');
  });

  it('Replace key -> a new key saved once, last 4 updated', async () => {
    const ai = card('openai', fakeAi({ openai: KEY }));
    expect(el('K-01.last4').textContent).toBe('•••• WXYZ');
    fireEvent.click(el('K-01.replace'));
    await saveAndTest('sk-TEST-zzzzzzzzzzzzzzzzNEW9');
    expect(ai.keys.set).toHaveBeenCalledTimes(1);
    expect(ai.keys.set).toHaveBeenCalledWith('openai', 'sk-TEST-zzzzzzzzzzzzzzzzNEW9', { remember: false });
    await waitFor(() => expect(el('K-01.last4').textContent).toBe('•••• NEW9'));
  });

  // Review m-1: Delete key… while the connection test is still out. The late answer belongs to a key that is gone.
  it('Delete key… during a test: the late "ok" is dropped — "Not set", no result line, no onSaved; Testing… ends', async () => {
    const ai = fakeAi();
    let answer!: (r: TestConnectionResult) => void;
    (ai.testConnection as unknown as ReturnType<typeof vi.fn>).mockImplementation(() => new Promise<TestConnectionResult>((r) => (answer = r)));
    const onSaved = vi.fn();
    renderI18n(<ProviderKeyCard provider="openai" ai={ai} initial={null} onSaved={onSaved} />);
    await saveAndTest(KEY);
    expect(el('K-01.test').textContent).toBe('Testing…');
    fireEvent.click(el('K-01.delete'));
    await act(async () => fireEvent.click((await screen.findByTestId(tid('K-01.deleteDialog', 'openai'))).querySelectorAll('button')[1]!));
    await act(async () => answer({ ok: true, latencyMs: 90 }));
    expect(el('K-01.status').textContent).toBe('Not set');
    expect(el('K-01.result').textContent).toBe('');
    expect(el('K-01.saveTest').textContent).toBe('Save and test');
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('the card goes away (sheet closed) during a test: the late "ok" calls no onSaved', async () => {
    const ai = fakeAi();
    let answer!: (r: TestConnectionResult) => void;
    (ai.testConnection as unknown as ReturnType<typeof vi.fn>).mockImplementation(() => new Promise<TestConnectionResult>((r) => (answer = r)));
    const onSaved = vi.fn();
    const r = renderI18n(<ProviderKeyCard provider="openai" ai={ai} initial={null} onSaved={onSaved} />);
    await saveAndTest(KEY);
    r.unmount();
    await act(async () => answer({ ok: true, latencyMs: 90 }));
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('an empty save sets nothing and marks the field', async () => {
    const ai = card();
    await act(async () => fireEvent.click(el('K-01.saveTest')));
    expect(ai.keys.set).not.toHaveBeenCalled();
    expect(el('K-01.key').getAttribute('aria-invalid')).toBe('true');
  });
});
