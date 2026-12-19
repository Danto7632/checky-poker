// Export download (A-STO-EXPORT, data-model-erd §5): storage gives the Blob, the app names and saves it — one function
// for S-02 "Export my data", DeleteAllDialog "Export first" and V-01's Export link. Platform only: an object URL and a
// hidden <a download>, no library. The file name carries the LOCAL date: checky-poker-export-YYYYMMDD.json.
// The Blob holds no key, rpk, device secret or room code (storage never stores them where exportAll reads — SC12);
// nothing here adds anything to it. Its skippedRecords (stored hands an import would refuse, left out — lead R3-L1 ②)
// is handed back so the caller can say so (useExport.tsx).
import type { ExportBlob } from '@/storage';

/** checky-poker-export-20261218.json for 18 Dec 2026 in this time zone. */
export function exportFileName(now: Date): string {
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  return `checky-poker-export-${p(now.getFullYear(), 4)}${p(now.getMonth() + 1)}${p(now.getDate())}.json`;
}

// ponytail: the object URL is revoked after a fixed 1 s — WebKit can fail a blob download whose URL is revoked in the
// same task; lengthen it if a slow device ever reports an empty or failed file.
const REVOKE_MS = 1000;

/**
 * Saves exportAll()'s Blob as a download and resolves with how many stored hands it left out (0 for a fake storage
 * that does not say). Rejects with exportAll's own error; useExport turns it into the caller's message.
 */
export async function downloadExport(exportAll: () => Promise<ExportBlob>, now: Date = new Date()): Promise<number> {
  const blob = await exportAll();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = exportFileName(now);
  a.hidden = true;
  document.body.appendChild(a);
  try {
    a.click();
  } finally {
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), REVOKE_MS);
  }
  return blob.skippedRecords ?? 0;
}
