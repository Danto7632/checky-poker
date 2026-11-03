// Blinds presets, small/big (ui-spec R-01 and T-05 Change blinds): one list for the R-01 sheet and Host tools, kept
// apart so the table's Host tools do not pull in the whole sheet.
export const BLIND_PRESETS: readonly (readonly [number, number])[] = [
  [25, 50],
  [50, 100],
  [100, 200],
  [250, 500],
];
