// The one Nickname rule (types.core.v1 Nickname, DV16, M3A-11): trim, then count CODE POINTS, not UTF-16
// units, so one emoji counts as 1. storage profile.save, the host G.HELLO check (2-1) and the app P-01 form
// must agree, so they all call this function (app reaches it through @checky/engine/protocol). Where a name comes
// from outside this device's form — profile import, a guest's G.HELLO (table/seating.ts) — the invisible-text rule
// (record/limits.ts stripInvisibleText) runs first, in the same order as the form (lead R3-L19, R4-L5).
//
// The limits come from config defaults.DV16 at the call site: the engine does not hard-code DV numbers.
//
//   normalizeNickname('  Kai  ', {min: 1, max: 16})  -> 'Kai'
//   normalizeNickname('   ', {min: 1, max: 16})      -> null
//   normalizeNickname('😀'.repeat(16), {min:1,max:16}) -> 16 emoji (valid)
export function normalizeNickname(raw: string, limits: { readonly min: number; readonly max: number }): string | null {
  const trimmed = raw.trim();
  // A code point is one or two UTF-16 units, so more than 2 * max units is over the limit — answered without spreading
  // a huge string into an array (an imported 60-million-character nickname took 1.1 s and about 1 GB, review o-7).
  if (trimmed.length > 2 * limits.max) return null;
  const codePoints = [...trimmed].length;
  return codePoints >= limits.min && codePoints <= limits.max ? trimmed : null;
}
