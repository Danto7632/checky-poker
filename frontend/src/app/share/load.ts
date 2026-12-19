// /replay's chunk (SH-02 / SH-03, lazy behind GateRoute). Same-folder import() only (lint). SH-01 has no chunk of its
// own: it is a static part of the table and history chunks (see ShareFromResult).
export const loadReplayScreen = () => import('./ReplayScreen');
