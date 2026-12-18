// CallCapNotice (3-3 AC-12; US22 AC4, FS-BOT-3·4, DV10): the owner's banners under the HUD — 80 % warn, the cap
// reached (N-LLM-CAP) with "Raise limit to {cap×2}" -> decider.setCap(cap × 2) once, a rejected key (N-LLM-KEY) with
// "Open AI keys" (the K-01 sheet over the table). Notices from snapshot.notices only; usage from the decider.
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PlayerView } from '@checky/engine/protocol';
import type { ClientNotice } from '@/session';
import { fakeDecider } from '../testing/fake-ai';
import { renderI18n } from '../testing/render';
import { fakeView } from '../testing/table-fixtures';
import { CallCapNotice } from './CallCapNotice';

afterEach(cleanup);

const view: PlayerView = fakeView('my-turn');
const cap: ClientNotice = { code: 'N-LLM-CAP', p: { cap: 300 }, atMs: 10 };
const key: ClientNotice = { code: 'N-LLM-KEY', p: { provider: 'openai', seat: 5 }, atMs: 11 };

describe('CallCapNotice', () => {
  it('under 80 %: nothing; from 80 %: the warn line', () => {
    const d = fakeDecider({ calls: 200, cap: 300 });
    renderI18n(<CallCapNotice decider={d} notices={[]} view={view} onOpenKeys={vi.fn()} />);
    expect(screen.queryByTestId('T-05.usageWarn')).toBeNull();
    act(() => d.setUsage({ calls: 240 }));
    const warn = screen.getByTestId('T-05.usageWarn');
    expect(warn.textContent).toBe('240 of 300 AI calls used in this room.');
    expect(warn.getAttribute('role')).toBe('alert');
  });

  it('N-LLM-CAP at the cap: the warn banner + "Raise limit to 600" -> setCap(600) once, then it goes', () => {
    const d = fakeDecider({ calls: 300, cap: 300 });
    renderI18n(<CallCapNotice decider={d} notices={[cap]} view={view} onOpenKeys={vi.fn()} />);
    expect(screen.getByTestId('T-05.capNotice').textContent).toContain('AI call limit reached (300). Bots now use house rules.');
    expect(screen.queryByTestId('T-05.usageWarn')).toBeNull(); // one banner for one fact
    fireEvent.click(screen.getByTestId('T-05.raiseCap'));
    expect(d.setCap).toHaveBeenCalledTimes(1);
    expect(d.setCap).toHaveBeenCalledWith(600);
    act(() => d.setUsage({ cap: 600 }));
    expect(screen.queryByTestId('T-05.capNotice')).toBeNull();
  });

  it('N-LLM-KEY: critical "OpenAI (GPT) rejected your key, so Lena now uses house rules…" + Open AI keys (gone once opened)', () => {
    const onOpenKeys = vi.fn();
    renderI18n(<CallCapNotice decider={fakeDecider()} notices={[key]} view={view} onOpenKeys={onOpenKeys} />);
    const banner = screen.getByTestId('T-05.keyNotice');
    expect(banner.textContent).toContain('OpenAI (GPT) rejected your key, so Lena now uses house rules. Check your key in Settings.');
    expect(banner.className).toContain('critical');
    fireEvent.click(screen.getByTestId('T-05.openKeys'));
    expect(onOpenKeys).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('T-05.keyNotice')).toBeNull();
  });

  it('ja', () => {
    renderI18n(<CallCapNotice decider={fakeDecider({ calls: 300, cap: 300 })} notices={[cap, key]} view={view} onOpenKeys={vi.fn()} />, 'ja');
    expect(screen.getByTestId('T-05.capNotice').textContent).toContain('AI呼び出しの上限（300回）に達しました。');
    expect(screen.getByTestId('T-05.raiseCap').textContent).toBe('上限を600に上げる');
    expect(screen.getByTestId('T-05.openKeys').textContent).toBe('AIキーを開く');
  });
});
