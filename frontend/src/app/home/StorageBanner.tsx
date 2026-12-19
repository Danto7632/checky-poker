// Storage problems as a banner (E-STO-UNAVAILABLE / E-STO-QUOTA / E-STO-BLOCKED, surface banner) on H-01 and V-01.
// The game keeps working in every case; the banner only explains why hands may not be kept.
// One banner per tab for one cause (lead review 3 F-JN-S1 (b), w5-r3-design-pre §7.4): when G-01 already showed its
// neutral gate.storageWarn in this tab, E-STO-UNAVAILABLE is not repeated here. A tab where this banner does show
// E-STO-UNAVAILABLE never wrote consent (it passed the notice on an earlier visit), so the cause is IndexedDB and
// "…hands won't be kept." is true. The memory is the page's only (nothing stored), see gateStorageWarnShown.
import { useI18n } from '../i18n/useT';
import { useServices } from '../shell/ServicesProvider';
import { Banner } from '../ui/Banner';

let gateWarned = false;

/** G-01 calls this when it shows gate.storageWarn (GateRoute). */
export function markGateStorageWarn(): void {
  gateWarned = true;
}

/** Whether this page showed gate.storageWarn already. */
export function gateStorageWarnShown(): boolean {
  return gateWarned;
}

/** Test hook: forget the page memory. */
export function resetGateStorageWarnForTest(): void {
  gateWarned = false;
}

export function StorageBanner({ screen = 'H-01' }: { screen?: 'H-01' | 'V-01' }) {
  const { td } = useI18n();
  const { storageIssue } = useServices();
  if (storageIssue === null || (storageIssue === 'E-STO-UNAVAILABLE' && gateWarned)) return null;
  return (
    <Banner tone="warn" testId={`${screen}.storageBanner`}>
      {td(`err.${storageIssue}`)}
    </Banner>
  );
}
