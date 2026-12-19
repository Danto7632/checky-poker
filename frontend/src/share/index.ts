// frontend/src/share public API (api.share.v1): the link encoder (A-SHR-ENCODE, 2-2 draft, 4-2 final), the decoder
// (A-SHR-DECODE) and the landing demo loader (A-SHR-DEMO).
export { encodeShare } from './encode';
export type { ShareEncodeResult } from './encode';
export { decodeShare } from './decode';
export type { ShareDecodeResult } from './decode';
export { loadDemo } from './demo';
