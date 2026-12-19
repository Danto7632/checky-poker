// A-SHR-ENCODE (I-16 draft in 2-2, final in 4-2): HandRecordV1 -> https://<origin>/replay#1.<base64url(deflate-raw(
// UTF-8(JSON)))> with no padding (share.link.v1). The link is the hand: nothing is uploaded. Same record + same
// browser = same URL (deflate output is deterministic for one implementation; across browsers only the decoded
// payload is equal). Over DV15 the link is fitted by trim.ts (thoughts, then bot chat); if it still does not fit it
// is made anyway with overLimit (the sheet warns E-SHR-TOO-LONG). Bot text goes in as recorded: the encoder renames
// nobody inside it (lead R1-L4 — names are replaced at the source, and SH-01 previews what is shared).
//
// Refused with CheckyError('E-SHR-UNSUPPORTED'): a record that was itself shared to us (mode 'shared', no
// re-sharing — the sheet is hidden, this is the second line, D-S10), and a browser without deflate-raw (D-S11).
import { defaults } from '@/config';
import type { HandRecordV1 } from '@checky/engine/record';
import { base64urlEncode, CheckyError } from '@checky/engine/util';
import { deflateRaw, isDeflateRawSupported } from './compress';
import { F, toPayload, type SharePayloadV1 } from './payload';
import { fitToLink } from './trim';

export const LINK_VERSION = 1;

export interface ShareEncodeResult {
  url: string;
  length: number;
  trimmed: 'none' | 'thoughts' | 'botChat';
  overLimit: boolean;
  contents: { heroCards: boolean; botCount: number; thoughts: number; botChat: number; anonymizedHumans: number };
}

async function pack(p: SharePayloadV1): Promise<string> {
  return base64urlEncode(await deflateRaw(new TextEncoder().encode(JSON.stringify(p))));
}

export async function encodeShare(record: HandRecordV1, opts: { origin: string }): Promise<ShareEncodeResult> {
  if (record.mode === 'shared' || !isDeflateRawSupported()) throw new CheckyError('E-SHR-UNSUPPORTED');
  // The origin only: a trailing slash or a path in opts.origin must not change the link.
  const prefix = `${new URL(opts.origin).origin}/replay#${LINK_VERSION}.`;
  const max = defaults.DV15;
  const fitted = await fitToLink(toPayload(record), async (p) => prefix.length + (await pack(p)).length, max);
  const p = fitted.payload;
  const url = prefix + (await pack(p));
  return {
    url,
    length: url.length,
    trimmed: fitted.trimmed,
    overLimit: url.length > max,
    contents: {
      heroCards: p[F.heroCards] !== '',
      botCount: p[F.seats].filter((s) => s[0] === 'b').length,
      thoughts: p[F.thoughts].length,
      botChat: p[F.botChat].length,
      anonymizedHumans: p[F.seats].filter((s) => s[0] === 'p').length,
    },
  };
}
