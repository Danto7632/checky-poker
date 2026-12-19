// /help/connect's chunk (lazy behind GateRoute; scan-allow practice_flow.outside). Same-folder import() only (lint).
export const loadHelpConnectPage = () => import('./HelpConnectPage');
// S-01's AI keys cards (3-3): a chunk of their own, fetched when S-01 opens, so the pre-gate entry chunk does not carry
// the key cards and the Radix dialog / switch code they bring (scan-allow practice_flow.outside).
export const loadKeysCards = () => import('./KeysSection');
// S-01's #data body (4-3 S-02): its own chunk for the same reason (Radix dialogs, progress).
export const loadDataSection = () => import('./DataSection');
