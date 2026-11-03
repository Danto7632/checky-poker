// P-01 nickname (FS-GATE-5/7, US2, US5 AC2). Two variants:
//   create   one field, a local avatar, Continue. Saving touches only this browser's storage (no fetch/XHR/WebSocket —
//            NicknameScreen.test.tsx spies on all three).
//   confirm  an invite link opened with a profile already saved: "Join as {name}?" with the avatar and name large,
//            Take a seat (one click to the table, FS-GATE-7) or Change nickname -> the create variant, prefilled.
// `onDone` runs after Take a seat, or after a save (GateRoute then lets /join through without asking again).
import { useState, type FormEvent } from 'react';
import { defaults } from '@/config';
import { useI18n } from '../i18n/useT';
import { useServices } from '../shell/ServicesProvider';
import { Avatar, randomAvatarSeed } from '../ui/Avatar';
import { Button } from '../ui/Button';
import { GateCard } from './GateCard';
import { errorCode, nicknameProblem } from './nickname';
import { ProfileFields } from './ProfileFields';

export interface NicknameScreenProps {
  /** The invite-link confirm variant (needs a saved profile). */
  confirm?: boolean;
  onDone?: () => void;
}

export function NicknameScreen({ confirm = false, onDone }: NicknameScreenProps) {
  const { t, td } = useI18n();
  const { saveProfile, profile } = useServices();
  const [editing, setEditing] = useState(!confirm || !profile);
  const [nickname, setNickname] = useState(confirm && profile ? profile.nickname : '');
  const [avatarSeed, setAvatarSeed] = useState(() => (confirm && profile ? profile.avatarSeed : randomAvatarSeed()));
  const [blurred, setBlurred] = useState(false);
  const [saving, setSaving] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const valid = nicknameProblem(nickname, defaults.DV16) === null;

  if (!editing && profile) {
    return (
      <GateCard title={t('profile.confirm.title', { name: profile.nickname })} testId="P-01.card">
        <div className="flex items-center gap-4" data-testid="P-01.confirm">
          <Avatar name={profile.nickname} seed={profile.avatarSeed} size={64} />
          <span className="text-title-sm font-semibold">{profile.nickname}</span>
        </div>
        <div className="flex flex-col gap-2">
          <Button variant="primary" size="lg" onClick={() => onDone?.()} data-testid="P-01.takeSeat">
            {t('profile.takeSeat')}
          </Button>
          <Button variant="ghost" onClick={() => setEditing(true)} data-testid="P-01.change">
            {t('profile.confirm.change')}
          </Button>
        </div>
      </GateCard>
    );
  }

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (!valid || saving) return;
    setSaving(true);
    setSubmitError(null);
    saveProfile({ nickname, avatarSeed }).then(
      () => onDone?.(),
      (err: unknown) => {
        setSaving(false);
        setSubmitError(td(`err.${errorCode(err) ?? 'E-PROFILE-NICK-INVALID'}`));
      },
    );
  };

  return (
    <GateCard title={t('profile.title')} testId="P-01.card">
      <form className="flex flex-col gap-6" onSubmit={submit} noValidate>
        <ProfileFields
          screen="P-01"
          nickname={nickname}
          onNickname={(v) => {
            setNickname(v);
            setSubmitError(null);
          }}
          avatarSeed={avatarSeed}
          onAvatarSeed={setAvatarSeed}
          blurred={blurred}
          onBlur={() => setBlurred(true)}
          submitError={submitError}
        />
        <p className="text-small text-muted-foreground">{t('profile.privacy')}</p>
        <Button type="submit" variant="primary" size="lg" disabled={!valid} loading={saving} data-testid="P-01.continue">
          {t('profile.continue')}
        </Button>
      </form>
    </GateCard>
  );
}
