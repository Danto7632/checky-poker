// The error codes the net layer itself reports (api.net.v1). Types only: the codes are the contract's (errors.v1),
// net never invents one.

/** RoomConnection.onJoinError reasons. Per peer (Trystero 0.26.0 onJoinError), judged by session (join_error_rule). */
export type JoinErrorCode = 'E-NET-ICE-FAILED' | 'E-NET-RELAY-UNREACHABLE';
