// A-SHR-DEMO (I-19, SS31 rules 1-5): the landing demo hand. /demo/<lang>.txt holds one line, '1.<payload>' — a link
// made by the app's own Share — and goes through decodeShare like any link. Same origin only (a relative path, and
// a redirect is an error, so the request cannot end up elsewhere); no storage read or write, so it may run before
// the consent gate. The feature flag (VITE_FEATURE_LANDING_DEMO) is the landing's business, not this loader's.
//
// Missing file for the language (any non-2xx, or the request failing) -> the English file. Neither there -> reject
// with Error('demo: no demo file'); the landing then simply shows no demo. A file that is there but does not decode
// is a broken release artifact, not a missing one: reject with CheckyError(<decode code>) and do not fall back.
import type { HandRecordV1, Lang } from '@checky/engine/record';
import { CheckyError } from '@checky/engine/util';
import { decodeShare } from './decode';

const LANGS: readonly Lang[] = ['en', 'ja', 'ko'];

async function read(lang: Lang): Promise<string | null> {
  try {
    const res = await fetch(`/demo/${lang}.txt`, { redirect: 'error', credentials: 'same-origin' });
    return res.ok ? (await res.text()).trim() : null;
  } catch {
    return null;
  }
}

export async function loadDemo(lang: Lang): Promise<HandRecordV1> {
  if (!LANGS.includes(lang)) throw new RangeError('loadDemo: unknown language');
  const text = (lang === 'en' ? null : await read(lang)) ?? (await read('en'));
  if (text === null) throw new Error('demo: no demo file');
  const r = await decodeShare(text);
  if (!r.ok) throw new CheckyError(r.code);
  return r.record;
}
