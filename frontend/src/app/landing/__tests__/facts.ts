// Test helper (landing/__tests__): the PageFacts vite.config.ts builds, from the same sources — the relay host names
// from session relayOrigins() (net/relays.ts), theme-color from tokens.css — with switches for the cases a test needs.
// Also renders an entry file exactly as the build does: renderEntry() on the file's own bytes.
import { relayOrigins } from '@/session';
import { readRepoFile } from '../../testing/node-fs';
import { renderEntry, type PageFacts } from '../pages';

export function factsFor(over: Partial<PageFacts> = {}): PageFacts {
  const ink = /--ink-950:\s*(#[0-9A-Fa-f]{6})\b/.exec(readRepoFile('frontend/src/styles/tokens.css'));
  if (ink === null) throw new Error('tokens.css --ink-950 not found');
  return {
    contact: { handle: null, email: null },
    relayHosts: relayOrigins().map((o) => new URL(o).hostname),
    arena: true,
    demo: true,
    images: { poster: { en: true, ja: true }, u3: { en: true, ja: true } },
    updated: null,
    themeColor: ink[1]!,
    ...over,
  };
}

/** The built document of an entry file (relative to frontend/), parsed. */
export function built(file: string, facts: PageFacts = factsFor()): { html: string; doc: Document } {
  const html = renderEntry(file, readRepoFile(`frontend/${file}`), facts);
  if (html === null) throw new Error(`${file} is not a static-page entry`);
  // happy-dom tries to fetch a parsed document's stylesheets and logs a refusal; the tests read the CSS link from `html`.
  return { html, doc: new DOMParser().parseFromString(html.replace(/rel="stylesheet"/g, 'rel="x-stylesheet"'), 'text/html') };
}

export const text = (doc: Document, testId: string): string => doc.querySelector(`[data-testid="${testId}"]`)?.textContent?.trim() ?? '';
