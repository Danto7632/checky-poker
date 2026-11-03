// Liveness timers (ADR-0008, protocol.p2p.v1 heartbeat), reached as `heartbeat` of the lazy net runtime. Two
// primitives, used by session:
//   startHeartbeat — send one heartbeat every interval (guest.ts: G.HB, or G.HELLO while re-admission is pending, to
//                    its host; the host's H.HB is made by the Worker shell instead, because only the Worker knows `vs`)
//   watchSilence   — fire once when nothing was heard for `ms` (guest.ts: host 3,500 ms -> host_lost; host.ts: a
//                    guest conn 5,000 ms -> W.PEER_GONE); every touch() restarts the wait, also after it fired
// Plain setTimeout/setInterval: tests drive them with fake timers (heartbeat.test.ts).

export function startHeartbeat(intervalMs: number, send: () => void): () => void {
  const id = setInterval(send, intervalMs);
  return () => clearInterval(id);
}

export interface SilenceWatch {
  /** Something was heard: restart the wait (also re-arms after it fired). */
  touch(): void;
  stop(): void;
}

export function watchSilence(ms: number, onSilence: () => void): SilenceWatch {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const arm = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      onSilence();
    }, ms);
  };
  arm();
  return {
    touch: arm,
    stop() {
      if (timer !== null) clearTimeout(timer);
      timer = null;
    },
  };
}
