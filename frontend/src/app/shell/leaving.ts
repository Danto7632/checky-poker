// "This page is going away on purpose and must not ask first" — set once, never cleared (the page is leaving).
// Today only one move needs it: another tab's (or this tab's) "Delete everything" sends every open tab to /app with
// location.replace (shell/WipeListener). A host's tab still holds the room's unload guard there, and a "Leave site?"
// question would let the host stay in a room whose data is gone — so the guard reads this flag and stands down
// (contract wipe_broadcast ③ and A-APP-UNLOAD-GUARD wipe_rule, lead R4 kickoff L2 check 3; the room ends by host loss, SS12).
let leaving = false;

export function leaveWithoutAsking(): void {
  leaving = true;
}

export function leavingWithoutAsking(): boolean {
  return leaving;
}
