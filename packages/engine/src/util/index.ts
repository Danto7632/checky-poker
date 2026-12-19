// @checky/engine/util — pure helpers every module may import (api.engine.protocol.v1 util_subpath).
export { CheckyError, isCheckyError } from './checky-error';
export { base64urlEncode, base64urlDecode } from './base64url';
export { randomId, randomBytesFrom } from './ids';
export { createSeededRng, randomInt } from './rng';
export type { Rng } from './rng';
export { utf8Encode, utf8Decode } from './utf8';
export { normalizeNickname } from './nickname';
// The record limits and the invisible-text rule live in record/limits.ts (lead R3-L4); re-exported here because ai
// may import only util values (code-structure section 3) and its bot-text sanitizer must apply the same rule.
export { RECORD_LIMITS, hasInvisibleText, stripInvisibleText } from '../record/limits';
