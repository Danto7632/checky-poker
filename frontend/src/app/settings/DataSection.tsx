// S-02 "Your data" (ui-spec S-02, SS24, US35·36·37, FS-DATA-1..3) — settings #data, the danger zone at the bottom.
//   Export   storage.exportAll() -> checky-poker-export-YYYYMMDD.json (export-download.ts); never carries a key (SC12).
//            Hands the file left out (damaged — R3-L1 ②) -> a warn banner under data.export.sub; a refusal with a
//            storage code -> a critical banner with its sentence under the button (useExport.tsx, w5-r4-design-pre §3.2)
//   Import   "Import…" picks a file (native <input type="file">); "Also import profile and settings" (on by default)
//            -> storage.importAll(file, {withProfileSettings, onProgress}). Until the first onProgress the bar has no
//            value and says "Checking your hands…"; then aria-valuenow = checked, aria-valuemax = total and "Checking
//            {n} hands…" ({n} = total, PH-17). The outcome opens ImportResultDialog. When the file's profile or settings
//            were applied, the profile, language, sound and chip unit on screen are read again.
//   Delete   "Delete everything on this browser…" -> DeleteAllDialog (keys first, then storage, then a full reload).
// The files the user picks are untrusted (kickoff L6): this screen only hands the Blob to storage, which checks size,
// shape and every record before writing anything (all or nothing) — nothing here parses it.
// keys.wipeAll comes from the game services' BYOK API, which every gated screen has already warmed (composition).
// This is the body of S-01's #data section: SettingsScreen draws the heading at once and loads this from its own chunk
// (settings/load.ts), so the dialogs and the progress bar stay out of the pre-gate entry (D-3-2).
import { useId, useRef, useState } from 'react';
import { countKey } from '../i18n/plural';
import { loadGameServices } from '../composition';
import { useI18n } from '../i18n/useT';
import { LegalLink } from '../legal/LegalLink';
import { usePreferences } from '../shell/preferences';
import { useServices } from '../shell/ServicesProvider';
import { formatInt } from '../table/format';
import { Button } from '../ui/Button';
import { Progress } from '../ui/Progress';
import { Toggle } from '../ui/Toggle';
import { DeleteAllDialog } from './DeleteAllDialog';
import { downloadExport } from './export-download';
import { ImportResultDialog, type ImportOutcome } from './ImportResultDialog';
import { ExportFailed, ExportSkipped, useExport } from './useExport';

export interface DataSectionProps {
  /** location.replace after a full wipe (tests inject a spy). */
  reload?: (path: string) => void;
}

export function DataSection({ reload = (p) => window.location.replace(p) }: DataSectionProps) {
  const { t, lang } = useI18n();
  const { services, reloadProfile } = useServices();
  const { reload: reloadPreferences } = usePreferences();
  const storage = services.storage;
  const [withProfile, setWithProfile] = useState(true);
  const [progress, setProgress] = useState<{ checked: number; total: number } | null | 'started'>(null);
  const [outcome, setOutcome] = useState<ImportOutcome | null>(null);
  const [wipeOpen, setWipeOpen] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const statusId = useId();

  const exportNow = () => downloadExport(() => storage.exportAll());
  // S-01 has no storage banner (StorageBanner is H-01's and V-01's), so a refused export says why right here.
  const exp = useExport(exportNow);
  const onFile = (picked: File | undefined) => {
    if (picked === undefined) return;
    setProgress('started');
    storage
      .importAll(picked, { withProfileSettings: withProfile, onProgress: (p) => setProgress({ checked: p.checked, total: p.total }) })
      .then(
        (report) => {
          setOutcome({ ok: true, report });
          if (report.profileApplied || report.settingsApplied) void reloadProfile();
          if (report.settingsApplied) void reloadPreferences();
        },
        (e: unknown) => {
          const code = typeof e === 'object' && e !== null ? (e as { code?: unknown }).code : undefined;
          setOutcome({ ok: false, code: typeof code === 'string' ? code : 'E-STO-IMPORT-CORRUPT' });
        },
      )
      .finally(() => setProgress(null));
  };
  const wipeKeys = () => loadGameServices(services).then((game) => game.ai.keys.wipeAll());

  const counted = progress !== null && progress !== 'started' ? progress : null;
  return (
    <>
      <p className="text-small text-muted-foreground">{t('data.intro')}</p>
      {/* What is kept on this device and for how long (w5-r4-design-pre §1.7 — new tab, see LegalLink). */}
      <p className="text-small" data-testid="S-02.privacy">
        <LegalLink page="privacy" anchor="on-device" />
      </p>
      <div className="flex flex-col gap-1">
        <Button onClick={exp.start} loading={exp.exporting} className="self-start" aria-describedby={`${statusId}-x`} data-testid="S-02.export">
          {t('data.export')}
        </Button>
        <p id={`${statusId}-x`} className="text-small text-muted-foreground">
          {t('data.export.sub')}
        </p>
        <ExportSkipped count={exp.skipped} testId="S-02.exportSkipped" />
        <ExportFailed failure={exp.failure} testId="S-02.exportErr" />
      </div>
      <div className="flex flex-col gap-2">
        <Toggle label={t('data.import.withProfile')} checked={withProfile} onCheckedChange={setWithProfile} disabled={progress !== null} testId="S-02.withProfile" />
        <Button onClick={() => file.current?.click()} loading={progress !== null} className="self-start" data-testid="S-02.import">
          {t('data.import')}
        </Button>
        <input
          ref={file}
          type="file"
          accept="application/json,.json"
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => {
            onFile(e.currentTarget.files?.[0]);
            e.currentTarget.value = ''; // the same file can be picked again
          }}
          data-testid="S-02.file"
        />
        {progress !== null ? (
          <div className="flex flex-col gap-1" data-testid="S-02.progress">
            <Progress label={t('data.import')} {...(counted !== null ? { value: counted.checked, max: Math.max(counted.total, 1) } : {})} testId="S-02.progressBar" />
            <p role="status" className="text-small text-muted-foreground">
              {counted === null ? t('data.import.progress.any') : t(countKey(lang, 'data.import.progress', counted.total), { n: formatInt(counted.total, lang) })}
            </p>
          </div>
        ) : null}
      </div>
      <div className="mt-2 flex flex-col gap-2 rounded-md border border-critical/40 p-4">
        <Button variant="danger" onClick={() => setWipeOpen(true)} className="self-start" data-testid="S-02.wipe">
          {t('data.wipe')}
        </Button>
      </div>
      <ImportResultDialog outcome={outcome} onClose={() => setOutcome(null)} />
      <DeleteAllDialog open={wipeOpen} onOpenChange={setWipeOpen} wipeKeys={wipeKeys} wipeAll={() => storage.wipeAll()} onExport={exportNow} reload={reload} />
    </>
  );
}
