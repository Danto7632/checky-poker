// Lead R3-L19 (b), w5-r4-design-pre §3.1: the nickname field drops hidden characters as they are typed or pasted (the
// engine's stripInvisibleText — the rule share and import use), says so in the hint line and a polite live region, and
// leaves an IME composition alone until it ends. P-01 and S-01 share ProfileFields.
import { useState } from 'react';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { en } from '../i18n/en';
import { ja } from '../i18n/ja';
import { renderI18n } from '../testing/render';
import { ProfileFields } from './ProfileFields';

afterEach(cleanup);

function Form({ initial = '' }: { initial?: string }) {
  const [nickname, setNickname] = useState(initial);
  const [blurred, setBlurred] = useState(false);
  return (
    <>
      <ProfileFields nickname={nickname} onNickname={setNickname} avatarSeed={1} onAvatarSeed={() => undefined} blurred={blurred} onBlur={() => setBlurred(true)} screen="P-01" />
      <output data-testid="saved">{nickname}</output>
    </>
  );
}

const field = () => screen.getByTestId('P-01.nickname') as HTMLInputElement;
const hint = () => document.getElementById(`${field().id}-hint`)?.textContent;
const ZWJ = '‍';
const RLO = '‮';
const ZWSP = '​';

describe.each([
  ['en', en],
  ['ja', ja],
] as const)('nickname input (%s)', (lang, dict) => {
  it('a pasted ZWJ is removed at once: the field, the saved value and the counter agree; the hint says so', () => {
    renderI18n(<Form />, lang);
    fireEvent.change(field(), { target: { value: `Kai${ZWJ}` } });
    expect(field().value).toBe('Kai');
    expect(screen.getByTestId('saved').textContent).toBe('Kai');
    expect(hint()).toBe(dict['profile.cleaned']);
    expect(screen.getByTestId('P-01.cleaned').textContent).toBe(dict['profile.cleaned']);
    expect(screen.getByText('3/16')).toBeTruthy();
  });

  it('a right-to-left override is removed; the next ordinary change brings the hint back', () => {
    renderI18n(<Form />, lang);
    fireEvent.change(field(), { target: { value: `${RLO}Kai` } });
    expect(field().value).toBe('Kai');
    fireEvent.change(field(), { target: { value: 'Kaia' } });
    expect(hint()).toBe(dict['profile.hint']);
  });

  it('only invisible characters: the field is empty, the hint says why, the empty error waits for blur', () => {
    renderI18n(<Form />, lang);
    fireEvent.change(field(), { target: { value: ZWSP } });
    expect(field().value).toBe('');
    expect(hint()).toBe(dict['profile.cleaned']);
    expect(field().getAttribute('aria-invalid')).toBeNull();
    fireEvent.blur(field());
    expect(field().getAttribute('aria-invalid')).toBe('true');
  });

  it('an ordinary name changes nothing and says nothing', () => {
    renderI18n(<Form />, lang);
    fireEvent.change(field(), { target: { value: 'みな' } });
    expect(field().value).toBe('みな');
    expect(hint()).toBe(dict['profile.hint']);
    expect(screen.getByTestId('P-01.cleaned').textContent).toBe('');
  });
});

describe('IME composition (Japanese input)', () => {
  it('a value changed while composing is kept as typed, then cleaned once at compositionend', () => {
    renderI18n(<Form />, 'ja');
    const input = field();
    // A change event that the browser marks as part of a composition.
    const composing = new InputEvent('input', { bubbles: true, isComposing: true });
    Object.defineProperty(input, 'value', { configurable: true, writable: true, value: `み${ZWJ}` });
    act(() => void input.dispatchEvent(composing));
    expect(screen.getByTestId('saved').textContent).toBe(`み${ZWJ}`);
    act(() => void input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true })));
    expect(screen.getByTestId('saved').textContent).toBe('み');
  });
});
