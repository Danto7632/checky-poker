// diagnose() for the app (api.session.v1 reexports): the net runtime's A-NET-DIAG behind the lazy loader, so the
// session index keeps Trystero out of every static graph (module_shape). The contract signature is already a
// Promise, so the wrapper changes nothing for callers.
import { loadNetRuntime } from '@/net';

export interface Diagnosis {
  relaysOpen: number;
  relaysTotal: number;
  natHint: 'stun_ok' | 'symmetric_suspected' | 'no_srflx' | 'unknown';
  online: boolean;
  /** Whether the last attempt's ICE servers had TURN entries (U-R1-7). For the diagnostics copy only; nothing on screen. */
  turn: 'on' | 'off';
}

export async function diagnose(): Promise<Diagnosis> {
  return (await loadNetRuntime()).diagnose();
}
