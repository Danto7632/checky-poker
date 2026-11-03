// The friend-room route chunks (lazy behind GateRoute; scan-allow practice_flow.outside — a friend room needs the
// network anyway). Same-folder import() only (lint).
export const loadHostScreen = () => import('./HostScreen');
export const loadJoinScreen = () => import('./JoinScreen');
// R-01's sheet, fetched when "Play with friends" is pressed: it brings Radix Dialog and RadioGroup, which would
// otherwise sit in the pre-gate entry chunk for every visitor (~70 KB measured).
export const loadCreateRoomSheet = () => import('./CreateRoomSheet');
