// K-02 local model (3-3 AC-5, US23, D23, ADR-0012): with VITE_FEATURE_LOCAL_LLM on, the Local card has "Checked in
// Chrome…", the endpoint (default http://localhost:11434/v1, saved through keys.set's endpoint — D-33-3), the model
// name, step 1 naming this app's origin with a copy button, step 2; a blocked test highlights the steps and offers
// "Ollama docs". Off: no Local card and no Local choice anywhere (AddBotSheet's providers are checked too).
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AddBotSheet } from '../bots/AddBotSheet';
import { fakeAi } from '../testing/fake-ai';
import { renderI18n } from '../testing/render';
import { OLLAMA_DOCS } from './external-links';
import { KeysSheet } from './KeysSection';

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

describe('K-02 with the flag on', () => {
  it('the Local card: Chrome note, default endpoint, the origin in step 1 with Copy, step 2', () => {
    renderI18n(<KeysSheet open onOpenChange={vi.fn()} ai={fakeAi()} />);
    expect(screen.getByTestId('K-01.cardLocal').textContent).toContain('Local model (experimental)');
    expect(screen.getByTestId('K-02.guide').textContent).toContain('Checked in Chrome. Other browsers may block it.');
    expect((screen.getByTestId('K-02.endpoint') as HTMLInputElement).value).toBe('http://localhost:11434/v1');
    const steps = screen.getByTestId('K-02.steps');
    expect(steps.textContent).toContain(`Let Ollama accept this site: set OLLAMA_ORIGINS to ${window.location.origin} and restart Ollama.`);
    expect(screen.getByTestId('K-02.origin').textContent).toBe(window.location.origin);
    expect(steps.textContent).toContain('When your browser asks to access devices on your local network, choose Allow.');
    expect(steps.dataset.blocked).toBe('false');
    expect(screen.queryByTestId('K-02.docs')).toBeNull();
  });

  it('Save and test: keys.set(local, "", {endpoint}) and testConnection(local, typed model); blocked -> local.err + steps highlighted + Ollama docs', async () => {
    const ai = fakeAi();
    ai.nextTest = { ok: false, code: 'E-LLM-LOCAL-BLOCKED' };
    renderI18n(<KeysSheet open onOpenChange={vi.fn()} ai={ai} />);
    fireEvent.change(screen.getByTestId('K-02.endpoint'), { target: { value: 'http://localhost:11500/v1' } });
    fireEvent.change(screen.getByTestId('K-02.model'), { target: { value: 'qwen3:8b' } });
    await act(async () => fireEvent.click(screen.getByTestId('K-01.saveTestLocal')));
    expect(ai.keys.set).toHaveBeenCalledWith('local', '', { remember: false, endpoint: 'http://localhost:11500/v1' });
    expect(ai.testConnection).toHaveBeenCalledWith('local', 'qwen3:8b');
    expect(screen.getByTestId('K-01.resultLocal').textContent).toBe('The browser or Ollama blocked the request. Check both steps above.');
    expect(screen.getByTestId('K-02.steps').dataset.blocked).toBe('true');
    const docs = screen.getByTestId('K-02.docs');
    expect(docs.getAttribute('href')).toBe(OLLAMA_DOCS);
    expect(docs.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('no model name: nothing saved, the model field marked', async () => {
    const ai = fakeAi();
    renderI18n(<KeysSheet open onOpenChange={vi.fn()} ai={ai} />);
    await act(async () => fireEvent.click(screen.getByTestId('K-01.saveTestLocal')));
    expect(ai.keys.set).not.toHaveBeenCalled();
    expect(screen.getByTestId('K-02.model').getAttribute('aria-invalid')).toBe('true');
  });

  // Review m-3 M03 (SC12): unlike the cloud cards, the Local card keeps its key field after saving, so only the
  // explicit emptying keeps a typed key out of the live `value` (and out of Show). Every attempt empties it — a save,
  // and a refused one (no model name).
  it('the optional key field is empty after Save and test — after a save and after a refused attempt', async () => {
    const ai = fakeAi();
    renderI18n(<KeysSheet open onOpenChange={vi.fn()} ai={ai} />);
    const field = () => screen.getByTestId('K-01.keyLocal') as HTMLInputElement;
    fireEvent.change(field(), { target: { value: 'sk-TEST-local-0000000000000000' } });
    await act(async () => fireEvent.click(screen.getByTestId('K-01.saveTestLocal')));
    expect(ai.keys.set).not.toHaveBeenCalled(); // refused: no model name
    expect(field().value).toBe('');
    fireEvent.change(screen.getByTestId('K-02.model'), { target: { value: 'qwen3:8b' } });
    fireEvent.change(field(), { target: { value: 'sk-TEST-local-0000000000000000' } });
    await act(async () => fireEvent.click(screen.getByTestId('K-01.saveTestLocal')));
    expect(ai.keys.set).toHaveBeenCalledWith('local', 'sk-TEST-local-0000000000000000', { remember: false, endpoint: 'http://localhost:11434/v1' });
    expect(field().value).toBe('');
  });

  it('a refused clipboard selects the origin and says so (E-UI-CLIPBOARD)', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('NotAllowedError')) }, configurable: true });
    renderI18n(<KeysSheet open onOpenChange={vi.fn()} ai={fakeAi()} />);
    await act(async () => fireEvent.click(screen.getByTestId('K-02.copyOrigin')));
    expect(window.getSelection()?.toString()).toBe(window.location.origin);
  });

  // design-pre §11.1 (lead R2-L17), required before R2-L9 is reverted: a copy that worked says so (M-COPY, the invite
  // card's rule), and the button is described by the origin it copies.
  it('Copy: "Copied" for 2 s with one polite announcement; the button is described by the origin (failed: no feedback)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const writeText = vi.fn(() => Promise.resolve());
      Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
      renderI18n(<KeysSheet open onOpenChange={vi.fn()} ai={fakeAi()} />);
      const button = screen.getByTestId('K-02.copyOrigin');
      const origin = screen.getByTestId('K-02.origin');
      expect(button.getAttribute('aria-describedby')).toBe(origin.id);
      expect(origin.id).not.toBe('');
      await act(async () => fireEvent.click(button));
      expect(writeText).toHaveBeenCalledWith(window.location.origin);
      expect(button.textContent).toBe('Copied');
      expect(button.parentElement!.querySelector('[aria-live="polite"]')!.textContent).toBe('Copied');
      act(() => vi.advanceTimersByTime(2000));
      expect(button.textContent).toBe('Copy');
      expect(button.parentElement!.querySelector('[aria-live="polite"]')!.textContent).toBe('');
    } finally {
      vi.useRealTimers();
    }
  });

  it('ja wording', () => {
    renderI18n(<KeysSheet open onOpenChange={vi.fn()} ai={fakeAi()} />, 'ja');
    expect(screen.getByTestId('K-02.guide').textContent).toContain('Chromeで確認した方法です。');
  });

  it('a saved Local key makes Local a provider choice in AddBotSheet', () => {
    renderI18n(<AddBotSheet open onOpenChange={vi.fn()} mode={{ kind: 'add', seat: 2 }} ai={fakeAi({ local: '' })} onSubmit={vi.fn()} onNeedKey={vi.fn()} />);
    expect(screen.getByTestId('T-04.providerLocal')).toBeTruthy();
  });
});

describe('K-02 with the flag off (ADR-0012)', () => {
  it('no Local card, and no Local choice even with a stored Local entry', () => {
    flag.local = false;
    renderI18n(<KeysSheet open onOpenChange={vi.fn()} ai={fakeAi({ local: '' })} />);
    expect(screen.queryByTestId('K-01.cardLocal')).toBeNull();
    expect(screen.queryByTestId('K-02.guide')).toBeNull();
    expect(screen.getByTestId('K-01.cardOpenai')).toBeTruthy();
    cleanup();
    renderI18n(<AddBotSheet open onOpenChange={vi.fn()} mode={{ kind: 'add', seat: 2 }} ai={fakeAi({ local: '', openai: 'sk-TEST-aaaaaaaaaaaa' })} onSubmit={vi.fn()} onNeedKey={vi.fn()} />);
    expect(screen.queryByTestId('T-04.providerLocal')).toBeNull();
    expect(screen.getByTestId('T-04.providerOpenai')).toBeTruthy();
  });
});
