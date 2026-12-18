// What a table render does NOT do (R2 review m-8). TableScreen renders on every snapshot, so per-render work adds up:
// the 1024 breakpoint keeps one matchMedia listener (no detach / re-attach per render), and Web Storage (keys.list())
// is read when the key sheet closes or saves, not per snapshot — while the "+" menu's AI item still turns from "Add an
// AI key first" to the provider line once a key is saved.
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeAi, fakeDecider } from '../testing/fake-ai';
import { renderI18n } from '../testing/render';
import { liveClient } from '../testing/table-fixtures';
import { TableScreen } from './TableScreen';

afterEach(cleanup);

describe('per-snapshot work on the table', () => {
  it('ten snapshots: the breakpoint listener is attached once; keys.list() is not read again', () => {
    const attached = vi.fn();
    window.matchMedia = ((q: string) => ({ matches: true, media: q, addEventListener: attached, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia;
    const client = liveClient('waiting');
    const ai = fakeAi();
    renderI18n(<TableScreen client={client} room={{ role: 'host', host: client, onCloseRoom: vi.fn(), onCancelWait: vi.fn() }} computeMetrics={undefined} liveOdds={false} onLiveOdds={vi.fn()} onLeave={vi.fn()} onRestart={vi.fn()} bots={{ decider: fakeDecider(), ai }} />);
    const attachedAfterMount = attached.mock.calls.length;
    const listsAfterMount = vi.mocked(ai.keys.list).mock.calls.length;
    for (let i = 0; i < 10; i += 1) act(() => client.push((s) => ({ ...s, notices: [...s.notices, { code: 'N-RESUMED', p: {}, atMs: i }] })));
    expect(attached.mock.calls.length).toBe(attachedAfterMount);
    expect(vi.mocked(ai.keys.list).mock.calls.length).toBe(listsAfterMount);
  });

  it('a key saved from the table: the AI item stops asking for a key', async () => {
    const client = liveClient('waiting');
    const ai = fakeAi();
    renderI18n(<TableScreen client={client} room={{ role: 'host', host: client, onCloseRoom: vi.fn(), onCancelWait: vi.fn() }} computeMetrics={undefined} liveOdds={false} onLiveOdds={vi.fn()} onLeave={vi.fn()} onRestart={vi.fn()} bots={{ decider: fakeDecider(), ai }} />);
    fireEvent.click(screen.getByTestId('T-01.addSeat1'));
    expect(screen.getByTestId('T-04.ai').textContent).toContain('Add an AI key first');
    await act(async () => fireEvent.click(screen.getByTestId('T-04.ai')));
    fireEvent.change(await screen.findByTestId('K-01.keyOpenai'), { target: { value: 'sk-TEST-0123456789abcdefWXYZ' } });
    await act(async () => fireEvent.click(screen.getByTestId('K-01.saveTestOpenai')));
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' }); // the AddBotSheet that followed
    fireEvent.click(await screen.findByTestId('T-01.addSeat2'));
    expect((await screen.findByTestId('T-04.ai')).textContent).toContain('GPT, Claude, Gemini or a local model');
  });

  // R2 re-review m-10 T15: the key is stored on Save and test even when its test then fails, and no onSaved follows;
  // closing the sheet with its X is the only event left to re-read the key store on.
  it('a key saved but its test failed, sheet closed with X: the AI item stops asking for a key', async () => {
    const client = liveClient('waiting');
    const ai = fakeAi();
    ai.nextTest = { ok: false, code: 'E-LLM-AUTH' };
    renderI18n(<TableScreen client={client} room={{ role: 'host', host: client, onCloseRoom: vi.fn(), onCancelWait: vi.fn() }} computeMetrics={undefined} liveOdds={false} onLiveOdds={vi.fn()} onLeave={vi.fn()} onRestart={vi.fn()} bots={{ decider: fakeDecider(), ai }} />);
    fireEvent.click(screen.getByTestId('T-01.addSeat1'));
    await act(async () => fireEvent.click(screen.getByTestId('T-04.ai')));
    fireEvent.change(await screen.findByTestId('K-01.keyOpenai'), { target: { value: 'sk-TEST-0123456789abcdefWXYZ' } });
    await act(async () => fireEvent.click(screen.getByTestId('K-01.saveTestOpenai')));
    expect(screen.getByTestId('K-01.sheet').textContent).toContain("Didn't connect");
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByTestId('K-01.sheet')).toBeNull();
    expect(screen.queryByTestId('T-04.sheet')).toBeNull(); // no AddBotSheet without a passing test
    fireEvent.click(screen.getByTestId('T-01.addSeat2'));
    expect((await screen.findByTestId('T-04.ai')).textContent).toContain('GPT, Claude, Gemini or a local model');
  });
});
