// Clipboard writes for the invite (E-UI-CLIPBOARD, errors.v1 toast + the link field selected — M3A-16). Runs inside a
// click handler: writeText needs a secure context and user activation. Resolves false when the browser refused
// (NotAllowedError), there is no Clipboard API, or the context is not secure; callers then show the toast and select
// a field with the text, which is the recovery path.
/** How long a copy button reads "Copied" after a success (M-COPY; InviteCard, LocalModelGuide). */
export const COPIED_MS = 2000;

export async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator === 'undefined' || navigator.clipboard === undefined) return false;
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
