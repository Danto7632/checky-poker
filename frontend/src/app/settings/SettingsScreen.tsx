// S-01 settings: #profile, #help (S-03, 2-3); 3-3 adds #keys, 4-3 #data as further sections. The hash only scrolls to
// its section, it is never stripped (routes.v1 fragments.section).
import { useEffect } from 'react';
import { useLocation } from 'react-router';
import { useT } from '../i18n/useT';
import { useServices } from '../shell/ServicesProvider';
import { HelpSection } from './HelpSection';
import { ProfileSection } from './ProfileSection';

export function SettingsScreen() {
  const t = useT();
  const { profile } = useServices();
  const { hash } = useLocation();
  useEffect(() => {
    if (hash.length > 1) document.getElementById(hash.slice(1))?.scrollIntoView?.();
  }, [hash]);
  return (
    <>
      <h1 className="text-title font-semibold">{t('settings.title')}</h1>
      {/* Mount once the profile is read, so the fields start from the stored values (always true behind GateRoute). */}
      {profile !== undefined ? <ProfileSection /> : null}
      <section id="help" aria-labelledby="S-03-title" className="flex flex-col gap-4 pt-4">
        <h2 id="S-03-title" className="text-title-sm font-semibold">
          {t('settings.help')}
        </h2>
        <HelpSection />
      </section>
      <p className="mt-auto pt-6 text-small text-muted-foreground">{t('footer.disclosure')}</p>
    </>
  );
}
