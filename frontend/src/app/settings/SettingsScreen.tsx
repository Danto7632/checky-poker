// S-01 settings: #profile, #sound, #table and #shortcuts (PreferenceSections), #keys (K-01/K-02, 3-3), #data (S-02 export / import / delete everything, 4-3), #help (S-03,
// 2-3). The hash scrolls to
// its section and is never stripped (routes.v1 fragments.section); #keys also moves focus to its heading (story 3-3
// "scroll and focus"), so a screen reader starts at the keys. The key cards come from their own chunk after S-01 is
// drawn and push #help down, so the hash's section is scrolled to once more when they arrive (R2 review m-9).
import { useCallback, useEffect, useState, type ComponentType } from 'react';
import { useLocation } from 'react-router';
import { useT } from '../i18n/useT';
import { useServices } from '../shell/ServicesProvider';
import { Banner } from '../ui/Banner';
import { Button } from '../ui/Button';
import { HelpSection } from './HelpSection';
import { loadDataSection, loadKeysCards } from './load';
import { ShortcutsSection, SoundSection, TableSection } from './PreferenceSections';
import { ProfileSection } from './ProfileSection';

/**
 * S-01 #keys (K-01): the heading at once, the cards from their own chunk (kept out of the pre-gate entry). If that
 * chunk does not come, the inline "This screen didn't load" + Try again (fragment rule, w5-r1-design-pre 1.3).
 */
function KeysSection({ onCards }: { onCards: () => void }) {
  const t = useT();
  const [Cards, setCards] = useState<ComponentType<{ onShown?: (() => void) | undefined }> | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => {
    setFailed(false);
    loadKeysCards().then(
      (m) => setCards(() => m.KeysCards),
      () => setFailed(true),
    );
  }, []);
  useEffect(load, [load]);
  return (
    <section id="keys" aria-labelledby="K-01-title" className="flex flex-col gap-4 pt-4" data-testid="K-01.section">
      <h2 id="K-01-title" tabIndex={-1} className="text-title-sm font-semibold outline-none">
        {t('keys.title')}
      </h2>
      {Cards !== null ? <Cards onShown={onCards} /> : null}
      {failed ? (
        <Banner tone="warn" testId="K-01.loadFail" actions={<Button size="sm" onClick={load}>{t('fail.retry')}</Button>}>
          {t('loadFail.title')}
        </Banner>
      ) : null}
    </section>
  );
}

/** S-01 #data (S-02): the heading at once, the body from its own chunk; the same inline retry if it does not come. */
function DataSlot() {
  const t = useT();
  const [Body, setBody] = useState<ComponentType | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => {
    setFailed(false);
    loadDataSection().then(
      (m) => setBody(() => m.DataSection),
      () => setFailed(true),
    );
  }, []);
  useEffect(load, [load]);
  return (
    <section id="data" aria-labelledby="S-02-title" className="flex flex-col gap-4 pt-4" data-testid="S-02.section">
      <h2 id="S-02-title" className="text-title-sm font-semibold">
        {t('data.title')}
      </h2>
      {Body !== null ? <Body /> : null}
      {failed ? (
        <Banner tone="warn" testId="S-02.loadFail" actions={<Button size="sm" onClick={load}>{t('fail.retry')}</Button>}>
          {t('loadFail.title')}
        </Banner>
      ) : null}
    </section>
  );
}

export function SettingsScreen() {
  const t = useT();
  const { profile } = useServices();
  const { hash } = useLocation();
  const scrollToHash = useCallback(() => {
    if (hash.length > 1) document.getElementById(hash.slice(1))?.scrollIntoView?.();
  }, [hash]);
  useEffect(() => {
    scrollToHash();
    if (hash === '#keys') document.getElementById('K-01-title')?.focus({ preventScroll: true });
  }, [hash, scrollToHash]);
  return (
    <>
      <h1 className="text-title font-semibold">{t('settings.title')}</h1>
      {/* Mount once the profile is read, so the fields start from the stored values (always true behind GateRoute). */}
      {profile !== undefined ? <ProfileSection /> : null}
      <SoundSection />
      <TableSection />
      <ShortcutsSection />
      <KeysSection onCards={scrollToHash} />
      <DataSlot />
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
