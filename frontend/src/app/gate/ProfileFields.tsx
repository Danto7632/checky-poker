// Avatar preview + shuffle + nickname field, shared by P-01 (create) and S-01 (profile section).
//
// Hidden characters (lead R3-L19 (b), w5-r4-design-pre §3.1, contract record.hand.v1 text_rule — the same
// stripInvisibleText the share decoder and the import use): every change to the field is replaced by the value without
// Cc / Cf / default-ignorable code points, so what the field shows is exactly what gets saved and shown at the table
// (a ZWJ emoji splits into its parts, a tag flag becomes a black flag — the cost R2-L22 accepted). While an IME is
// composing the value is left alone and cleaned once at compositionend (Japanese input); IMEs do not produce these
// characters, so that normally changes nothing. When a change removed something, the hint line says so
// (profile.cleaned instead of profile.hint, information, not an error) and a polite live region reads it, again on a
// repeat (useLiveRegion); the next change with nothing to remove brings the hint back. The counter and
// normalizeNickname see the cleaned value.
// ponytail: the caret jumps to the end when characters are stripped (React sets a new value); keep the caret offset if
// a user reports it (design-pre §3.1).
import { useState, type ChangeEvent, type CompositionEvent } from 'react';
import { Shuffle } from 'lucide-react';
import { stripInvisibleText } from '@checky/engine/record';
import { defaults } from '@/config';
import { useT } from '../i18n/useT';
import { Avatar, randomAvatarSeed } from '../ui/Avatar';
import { Field } from '../ui/Field';
import { IconButton } from '../ui/IconButton';
import { useLiveRegion } from '../ui/useLiveRegion';
import { nicknameProblem, visibleProblem } from './nickname';

const PROBLEM_KEY = { empty: 'profile.err.empty', spaces: 'profile.err.spaces', long: 'profile.err.long' } as const;

export interface ProfileFieldsProps {
  nickname: string;
  onNickname: (v: string) => void;
  avatarSeed: number;
  onAvatarSeed: (seed: number) => void;
  blurred: boolean;
  onBlur: () => void;
  /** Error from storage after submit (already translated). */
  submitError?: string | null | undefined;
  screen: 'P-01' | 'S-01';
}

export function ProfileFields({ nickname, onNickname, avatarSeed, onAvatarSeed, blurred, onBlur, submitError, screen }: ProfileFieldsProps) {
  const t = useT();
  const [cleaned, setCleaned] = useState(false);
  const [spoken, announce] = useLiveRegion();
  const problem = visibleProblem(nicknameProblem(nickname, defaults.DV16), blurred);
  const take = (raw: string) => {
    const clean = stripInvisibleText(raw);
    const removed = clean !== raw;
    setCleaned(removed);
    if (removed) announce([t('profile.cleaned')]);
    onNickname(clean);
  };
  const onChange = (e: ChangeEvent<HTMLInputElement>) => {
    const composing = (e.nativeEvent as InputEvent).isComposing === true;
    if (composing) onNickname(e.target.value);
    else take(e.target.value);
  };
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-4">
        <Avatar name={nickname} seed={avatarSeed} size={64} />
        <IconButton
          variant="secondary"
          label={t('profile.shuffle')}
          icon={<Shuffle width={20} height={20} />}
          onClick={() => onAvatarSeed(randomAvatarSeed())}
          data-testid={`${screen}.shuffle`}
        />
      </div>
      <Field
        label={t('profile.nickname')}
        value={nickname}
        onChange={onChange}
        onCompositionEnd={(e: CompositionEvent<HTMLInputElement>) => take(e.currentTarget.value)}
        onBlur={onBlur}
        autoComplete="nickname"
        counterMax={defaults.DV16.max}
        hint={t(cleaned ? 'profile.cleaned' : 'profile.hint')}
        error={problem ? t(PROBLEM_KEY[problem]) : submitError}
        testId={`${screen}.nickname`}
      />
      <span aria-live="polite" className="sr-only" data-testid={`${screen}.cleaned`}>
        {spoken.join(' ')}
      </span>
    </div>
  );
}
