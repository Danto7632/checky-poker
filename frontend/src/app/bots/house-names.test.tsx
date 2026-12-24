// Names and faces of the house bots: six of each, told apart in both languages.
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { translate, type TFunction } from '../i18n/useT';
import { renderI18n } from '../testing/render';
import { BotAvatar } from './BotAvatar';
import { BotFace } from './BotFace';
import { houseName, houseNamesBeside } from './house-names';

afterEach(cleanup);

describe.each(['en', 'ja'] as const)('house bot names (%s)', (lang) => {
  const t: TFunction = (key, vars) => translate(lang, key, vars);
  const names = [1, 2, 3, 4, 5, 6].map((n) => houseName(t, n));
  it('six different ones, short enough for a name plate; then a number', () => {
    expect(new Set(names).size).toBe(6);
    expect(names.every((n) => n.length >= 2 && n.length <= 6)).toBe(true);
    expect([houseName(t, 7), houseName(t, 14)]).toEqual([`${names[0]} 2`, `${names[1]} 3`]);
  });
  it('skips my own nickname', () => {
    const name = houseNamesBeside(t, names[1]!);
    expect([1, 2, 3, 4, 5].map(name)).toEqual([names[0], ...names.slice(2)]);
    expect([1, 2].map(houseNamesBeside(t, 'Danto'))).toEqual(names.slice(0, 2));
  });
});

describe('bot faces', () => {
  it('one per seat, six different drawings', () => {
    const drawn = [0, 1, 2, 3, 4, 5].map((i) => {
      const { container } = render(<BotFace index={i} />);
      const shapes = [...container.querySelectorAll('svg *')].map((n) => [n.tagName, ...[...n.attributes].map((at) => `${at.name}=${at.value}`)].join(' ')).join('\n');
      cleanup();
      return shapes;
    });
    expect(drawn.every((shapes) => shapes.length > 0)).toBe(true);
    expect(new Set(drawn).size).toBe(6);
  });
  it('the avatar is decoration, and only an AI bot has the "AI" tag', () => {
    const { container } = renderI18n(<BotAvatar seat={3} size={48} />);
    expect(container.firstElementChild!.getAttribute('aria-hidden')).toBe('true');
    expect(container.textContent).toBe('');
    cleanup();
    expect(renderI18n(<BotAvatar seat={3} size={48} engine="llm" />).container.textContent).toBe('AI');
  });
});
