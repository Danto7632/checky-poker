// Story 4-3 AC-5 (US38, SS25, FS-END-6 · FS-HIS-6) + R1-L4 / w5-r3-design-pre §7.1: the SH-01 sheet over encodeShare's
// result — the "In the link" / "Left out" summary from `contents`, trimmed / over-limit lines, the browser that cannot
// make links (E-SHR-UNSUPPORTED: critical inline + both buttons off), Copy link (Copied 2 s · failure = toast + the
// link field selected), Share… only with Web Share, and the bot-text preview with the quote note.
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HandRecordV1 } from '@checky/engine/record';
import type { ShareEncodeResult } from '@/share';
import { practiceRecords } from '../../../../packages/engine/test/helpers/records';
import { regressionRecords } from '../../../../packages/engine/test/helpers/regression';
import { renderI18n } from '../testing/render';
import { recordSet } from '../testing/review-fixtures';
import { installDomShims } from '../testing/setup-dom';
import { Toaster } from '../ui/Toast';
import { ShareSheet } from './ShareSheet';

const enc = vi.hoisted(() => ({ next: null as unknown as () => Promise<ShareEncodeResult>, calls: [] as unknown[] }));
vi.mock('@/share', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/share')>()),
  encodeShare: (...args: unknown[]) => {
    enc.calls.push(args);
    return enc.next();
  },
}));

installDomShims();
const R = recordSet(() => practiceRecords(60, 'andrew-r3'), () => regressionRecords('andrew-r3'));
const URL_ = 'https://checkypoker.pages.dev/replay#1.AAAA';
const result = (over: Partial<ShareEncodeResult> = {}, contents: Partial<ShareEncodeResult['contents']> = {}): ShareEncodeResult => ({
  url: URL_,
  length: URL_.length,
  trimmed: 'none',
  overLimit: false,
  contents: { heroCards: true, botCount: 5, thoughts: 0, botChat: 0, anonymizedHumans: 2, ...contents },
  ...over,
});

let clip: ReturnType<typeof vi.fn>;
beforeEach(() => {
  enc.calls = [];
  clip = vi.fn(() => Promise.resolve());
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: clip } });
  Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function open(record: HandRecordV1, lang: 'en' | 'ja' = 'en') {
  return renderI18n(
    <>
      <ShareSheet open onOpenChange={vi.fn()} record={record} />
      <Toaster />
    </>,
    lang,
  );
}

describe('encode results', () => {
  const record = R.practice(0);

  it('none: what is in the link and what is left out; origin = this page', async () => {
    enc.next = () => Promise.resolve(result());
    open(record);
    await screen.findByTestId('SH-01.contents');
    expect(enc.calls[0]).toEqual([record, { origin: window.location.origin }]);
    expect(screen.getByText('Your cards')).toBeTruthy();
    expect(screen.getByText('The board and every action')).toBeTruthy();
    expect(screen.getByTestId('SH-01.bots').textContent).toBe("Bots' cards, thoughts and chat (5 bots)");
    expect(screen.getByTestId('SH-01.names').textContent).toBe("Other players' names — shown as Player A, B… (2)");
    expect(screen.getByText('Your nickname — you\'re “Hero”')).toBeTruthy();
    expect(screen.getByText('The hand lives inside the link — nothing is uploaded.')).toBeTruthy();
    expect((screen.getByTestId('SH-01.link') as HTMLInputElement).value).toBe(URL_);
    expect(screen.queryByTestId('SH-01.trimmed')).toBeNull();
    expect(screen.queryByTestId('SH-01.long')).toBeNull();
    expect(screen.queryByTestId('SH-01.quoteNote')).toBeNull(); // no bot text in this link
  });

  it.each([
    ['thoughts', 'Some long thoughts were shortened to fit in one link.'],
    ['botChat', 'Some bot chat was left out to fit in one link.'],
  ] as const)('trimmed %s -> info line', async (trimmed, text) => {
    enc.next = () => Promise.resolve(result({ trimmed }));
    open(record);
    expect((await screen.findByTestId('SH-01.trimmed')).textContent).toBe(text);
  });

  it('overLimit -> warn "This link is long…", the link is still there', async () => {
    enc.next = () => Promise.resolve(result({ overLimit: true, length: 2400 }));
    open(record);
    expect((await screen.findByTestId('SH-01.long')).textContent).toBe('This link is long and may get cut off in some messengers.');
    expect((screen.getByTestId('SH-01.link') as HTMLInputElement).value).toBe(URL_);
  });

  // Thomas 4-3 m-4 N5: an arena record has no recording seat (me.seat null) — nobody in it is "you", so the sheet must
  // not claim "Your nickname — you're Hero".
  it('an arena hand: no "Your nickname — you\'re Hero" line (there is no Hero)', async () => {
    enc.next = () => Promise.resolve(result({}, { heroCards: false, anonymizedHumans: 0 }));
    open(R.arena());
    await screen.findByTestId('SH-01.contents');
    expect(screen.queryByText('Your nickname — you\'re “Hero”')).toBeNull();
    expect(screen.getByText("Anyone's hidden cards")).toBeTruthy();
  });

  it('one bot: "The bot\'s cards, thoughts and chat (1 bot)" (en singular)', async () => {
    enc.next = () => Promise.resolve(result({}, { botCount: 1 }));
    open(record);
    expect((await screen.findByTestId('SH-01.bots')).textContent).toBe("The bot's cards, thoughts and chat (1 bot)");
  });

  it('E-SHR-UNSUPPORTED (no CompressionStream): critical inline, Copy link and Share… off', async () => {
    Object.defineProperty(navigator, 'share', { configurable: true, value: vi.fn() });
    enc.next = () => Promise.reject(Object.assign(new Error('E-SHR-UNSUPPORTED'), { code: 'E-SHR-UNSUPPORTED' })); // CheckyError's shape
    open(record, 'ja');
    expect((await screen.findByTestId('SH-01.unsupported')).textContent).toBe('このブラウザでは共有リンクを作れません。ブラウザを更新するか、別のブラウザでお試しください。');
    expect(screen.getByTestId('SH-01.copyLink').getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByTestId('SH-01.native').getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(screen.getByTestId('SH-01.copyLink'));
    expect(clip).not.toHaveBeenCalled();
  });
});

describe('copy and share', () => {
  const record = R.practice(0);

  it('Copy link: the url to the clipboard, "Copied" for 2 s', async () => {
    enc.next = () => Promise.resolve(result());
    open(record);
    await screen.findByTestId('SH-01.contents');
    vi.useFakeTimers();
    await act(async () => fireEvent.click(screen.getByTestId('SH-01.copyLink')));
    expect(clip).toHaveBeenCalledWith(URL_);
    expect(screen.getByTestId('SH-01.copyLink').textContent).toBe('Copied');
    act(() => void vi.advanceTimersByTime(2000));
    expect(screen.getByTestId('SH-01.copyLink').textContent).toBe('Copy link');
  });

  it('copy refused (E-UI-CLIPBOARD): the toast, and the link field selected for a manual copy', async () => {
    clip.mockImplementation(() => Promise.reject(new DOMException('denied', 'NotAllowedError')));
    enc.next = () => Promise.resolve(result());
    open(record);
    await screen.findByTestId('SH-01.contents');
    await act(async () => fireEvent.click(screen.getByTestId('SH-01.copyLink')));
    expect(await screen.findByText("Couldn't copy. The link is selected — copy it yourself.")).toBeTruthy();
    const field = screen.getByTestId('SH-01.link') as HTMLInputElement;
    expect(document.activeElement).toBe(field);
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, URL_.length]);
  });

  it('Share… only where Web Share exists; it passes the url', async () => {
    const share = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'share', { configurable: true, value: share });
    enc.next = () => Promise.resolve(result());
    open(record);
    await screen.findByTestId('SH-01.contents');
    fireEvent.click(screen.getByTestId('SH-01.native'));
    expect(share).toHaveBeenCalledWith({ url: URL_ });
  });
});

describe('bot text can quote people (R1-L4, design-pre §7.1)', () => {
  it.each(['en', 'ja'] as const)('%s: the note + every bot thought and chat line verbatim, in a focusable 160 px box', async (lang) => {
    const base = R.botTalk();
    const quote = 'Mina said "all in, I dare you" — ok then.';
    const record: HandRecordV1 = { ...base, botChat: [{ ...base.botChat[0]!, text: quote }, ...base.botChat.slice(1)] };
    const thoughts = record.botReveals.flatMap((b) => b.decisions.filter((d) => d.thought !== '')).length;
    enc.next = () => Promise.resolve(result({}, { thoughts, botChat: record.botChat.length, botCount: record.botReveals.length }));
    open(record, lang);
    const note = await screen.findByTestId('SH-01.quoteNote');
    expect(note.textContent).toBe(
      lang === 'en'
        ? 'Bot thoughts and chat can quote what people wrote at the table. Check them below before you share.'
        : 'ボットの本音やチャットには、テーブルで人が書いた言葉が引用されることがあります。共有する前に下で確認してください。',
    );
    const box = screen.getByTestId('SH-01.botText');
    expect(box.getAttribute('tabindex')).toBe('0');
    expect(box.getAttribute('aria-label')).toBe(screen.getByTestId('SH-01.bots').textContent);
    expect(box.getAttribute('lang')).toBe(record.lang);
    expect(box.className).toContain('max-h-40');
    expect(box.textContent).toContain(quote);
    expect(box.querySelectorAll('li')).toHaveLength(thoughts + record.botChat.length);
  });
});

describe('the sheet opens from V-02 for my own record only', () => {
  it('a record given to it is encoded once per opening', async () => {
    enc.next = () => Promise.resolve(result());
    const { rerender } = renderI18n(<ShareSheet open={false} onOpenChange={vi.fn()} record={R.practice(0)} />);
    expect(enc.calls).toHaveLength(0);
    rerender(<ShareSheet open onOpenChange={vi.fn()} record={R.practice(0)} />);
    await waitFor(() => expect(enc.calls).toHaveLength(1));
  });
});
