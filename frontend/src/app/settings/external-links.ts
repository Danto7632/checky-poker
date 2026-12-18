// External pages the key screens link to (D-33-9: 3-3 AC-2, scan-dist S3 allow-list G-7). One file, read by the app
// AND by frontend/scripts/scan-dist.mjs (imported with Node's type stripping — so: no imports, erasable TypeScript
// only), so the built links and the scan's allow-list cannot drift apart. They are navigations (target _blank,
// rel noopener noreferrer), never fetches: CSP connect-src is not involved.
// Checked 2026-11-01 against each provider's own docs (story D-33-9); OpenAI's page was unreadable then [unverified].
export const KEY_PAGES = {
  openai: 'https://platform.openai.com/api-keys',
  anthropic: 'https://platform.claude.com/settings/keys',
  gemini: 'https://aistudio.google.com/apikey',
} as const;

export const OLLAMA_DOCS = 'https://docs.ollama.com/faq';

/** Every external link above, for the scan's allow-list. */
export const EXTERNAL_LINKS: readonly string[] = [...Object.values(KEY_PAGES), OLLAMA_DOCS];
