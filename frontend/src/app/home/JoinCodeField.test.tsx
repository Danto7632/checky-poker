// H-01 room code (AC-4, US6 AC1-AC3): normalisation is session's parseRoomCode; a bad code shows the right sentence at
// once and nothing connects; a good one goes on with the parsed code; the parser's chunk not loading is a load failure
// with Try again, never a format error (review m-2).
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatRoomCode, parseRoomCode } from '@/session';
import { renderI18n } from '../testing/render';
import { codeLengthOk, JoinCodeField } from './JoinCodeField';

afterEach(cleanup);

function show() {
  const onJoin = vi.fn();
  const parse = vi.fn((input: string) => new Promise<string>((resolve, reject) => {
    try {
      resolve(parseRoomCode(input));
    } catch (e) {
      reject(e);
    }
  }));
  renderI18n(<JoinCodeField parse={parse} onJoin={onJoin} />);
  const submit = async (value: string) => {
    fireEvent.change(screen.getByTestId('H-01.code'), { target: { value } });
    await act(async () => fireEvent.click(screen.getByTestId('H-01.codeJoin')));
  };
  return { onJoin, parse, submit };
}

describe('JoinCodeField', () => {
  it('mixed case, spaces and hyphens are accepted (session normalises): onJoin gets the 10-letter code', async () => {
    const { onJoin, submit } = show();
    await submit(' mu9yt-b22jy ');
    expect(onJoin).toHaveBeenCalledWith('MU9YTB22JY');
    expect(formatRoomCode('MU9YTB22JY')).toBe('MU9YT-B22JY');
  });

  it('wrong length -> "Room codes are 10 characters."; a letter not used -> the alphabet sentence; no join', async () => {
    const { onJoin, submit } = show();
    await submit('MU9YT-B22');
    expect(screen.getByTestId('H-01.codeError').textContent).toBe('Room codes are 10 characters.');
    await submit('MU9YT-B22JYX');
    expect(screen.getByTestId('H-01.codeError').textContent).toBe('Room codes are 10 characters.');
    await submit('MU9YT-B22JI'); // 10 letters, but I is not in the alphabet
    expect(screen.getByTestId('H-01.codeError').textContent).toBe("That code has a character we don't use. Codes use 2–9 and letters except I, L and O.");
    expect(screen.getByTestId('H-01.code').getAttribute('aria-invalid')).toBe('true');
    expect(onJoin).not.toHaveBeenCalled();
  });

  it('the length rule only picks the sentence (spaces and hyphens do not count)', () => {
    expect(codeLengthOk('AAAAA-BBBBB')).toBe(true);
    expect(codeLengthOk(' AAAAA BBBBB ')).toBe(true);
    expect(codeLengthOk('AAAAA-BBBB')).toBe(false);
  });
});

describe('JoinCodeField when the parser does not load (m-2)', () => {
  it('a valid code gets "This screen didn\'t load" + Try again, not a format sentence; Try again joins once it loads', async () => {
    const onJoin = vi.fn();
    let loaded = false;
    const parse = vi.fn((input: string) => (loaded ? Promise.resolve(parseRoomCode(input)) : Promise.reject(new TypeError('Failed to fetch dynamically imported module'))));
    renderI18n(<JoinCodeField parse={parse} onJoin={onJoin} />);
    fireEvent.change(screen.getByTestId('H-01.code'), { target: { value: 'K7M2Q-9XRT4' } });
    await act(async () => fireEvent.click(screen.getByTestId('H-01.codeJoin')));
    expect(screen.queryByTestId('H-01.codeError')).toBeNull();
    expect(screen.getByTestId('H-01.code').getAttribute('aria-invalid')).toBeNull();
    expect(screen.getByTestId('H-01.codeLoadFail').textContent).toContain("This screen didn't load");
    expect(screen.getByTestId('H-01.codeLoadFail').getAttribute('role')).toBe('alert');
    loaded = true;
    await act(async () => fireEvent.click(screen.getByTestId('H-01.codeRetry')));
    expect(onJoin).toHaveBeenCalledWith('K7M2Q9XRT4');
    expect(screen.queryByTestId('H-01.codeLoadFail')).toBeNull();
  });
});
