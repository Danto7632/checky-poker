// The main-thread half of the LLM bot bridge (bot.io.v1, SS15, story 3-1) — one per room that has a dealer Worker
// (friend host, practice, arena). Guests have none.
//
//   Worker W.BOT_REQ{reqId, input}  -> deps.botDecider.decide(input, signal) with one AbortController per reqId
//      resolve(decision)            -> W.BOT_RESULT{reqId, decision, code: null}
//      reject(CheckyError E-LLM-*)  -> W.BOT_RESULT{reqId, decision: null, code}   (the Worker plays the rule bot now)
//      reject(AbortError)           -> nothing: the Worker already played the rule bot (deadline) or the room ended
//      reject(anything else)        -> debugLog + code E-LLM-PARSE [reading: a decider bug, not the user's key]
//   no decider on this device       -> W.BOT_RESULT{reqId, decision: null, code: null} at once: the Worker's rule bot
//                                      plays as itself (source 'rule', D-P11) [reading, → @Paul]
//   Worker W.BOT_CANCEL{reqId}      -> abort that request (DV9 passed; the Worker decided without it)
//   decider event {t:'notice'}      -> this client's snapshot.notices (to: local, never to guests — notice_path, PH-14)
//
// The only handle on the Worker is the room's HostLease (R0-L12 ②): a result that resolves after the room gave the
// lease back is dropped by the lease itself, so it can never reach the next room even when a seeded room repeats the
// same reqId. dispose() — called when the room ends (release, revoke, crash) — aborts every decide() still running, so
// a paid call is not waited for when its answer would be dropped anyway [reading of R0-L12, story sync-2 reading].
// The bridge never retries (SS15) and never keeps a BotInput past its decide() call (not in snapshots or logs).
import type { ErrorCode, NoticeCode } from '@checky/engine/protocol';
import { isCheckyError } from '@checky/engine/util';
import type { BotDecider, BotInput } from '@/host';
import type { HostLease } from './shared-host';
import type { AppConfig } from './types';

export interface BotBridgeOptions {
  lease: HostLease;
  decider: BotDecider | undefined;
  /** A decider notice for this device's snapshot (N-LLM-KEY, N-LLM-CAP). */
  onNotice(code: NoticeCode, p: Record<string, unknown>): void;
  log: AppConfig['debugLog'];
}

export interface BotBridge {
  /** The room is over: abort every request in flight, stop listening. Idempotent. */
  dispose(): void;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isAbort = (e: unknown): boolean => isObj(e) && e.name === 'AbortError';

export function createBotBridge(o: BotBridgeOptions): BotBridge {
  const inflight = new Map<string, AbortController>();
  let disposed = false;

  function request(reqId: string, input: BotInput): void {
    const decider = o.decider;
    if (decider === undefined) {
      o.lease.post({ t: 'W.BOT_RESULT', reqId, decision: null, code: null });
      return;
    }
    inflight.get(reqId)?.abort(); // a repeated id from a seeded room: the newer request is the one waited for
    const ac = new AbortController();
    inflight.set(reqId, ac);
    // `mine` = still the request the Worker waits for under this id (not cancelled, not replaced, room not over).
    const mine = (): boolean => inflight.get(reqId) === ac && !ac.signal.aborted;
    let call: Promise<unknown>;
    try {
      call = decider.decide(input, ac.signal);
    } catch (e) {
      call = Promise.reject(e); // a decider that throws synchronously is answered like one that rejects
    }
    call.then(
      (decision) => {
        if (!mine()) return;
        inflight.delete(reqId);
        o.lease.post({ t: 'W.BOT_RESULT', reqId, decision, code: null });
      },
      (e: unknown) => {
        if (!mine() || isAbort(e)) {
          if (inflight.get(reqId) === ac) inflight.delete(reqId);
          return;
        }
        inflight.delete(reqId);
        // A decider bug is logged by code only, never with its text (it may quote the model output).
        if (!isCheckyError(e)) o.log('E-LLM-PARSE');
        const code: ErrorCode = isCheckyError(e) ? e.code : 'E-LLM-PARSE';
        o.lease.post({ t: 'W.BOT_RESULT', reqId, decision: null, code });
      },
    );
  }

  const unlisten = o.lease.onMessage((raw) => {
    if (disposed || !isObj(raw) || typeof raw.reqId !== 'string') return;
    if (raw.t === 'W.BOT_REQ') {
      if (!isObj(raw.input)) {
        o.log('E-PROTO-MALFORMED');
        return;
      }
      request(raw.reqId, raw.input as unknown as BotInput); // the room's own Worker built it (bot.io.v1)
    } else if (raw.t === 'W.BOT_CANCEL') {
      inflight.get(raw.reqId)?.abort();
      inflight.delete(raw.reqId);
    }
  });

  const unsubscribe =
    o.decider !== undefined && typeof o.decider.subscribe === 'function'
      ? o.decider.subscribe((e) => {
          if (!disposed && e.t === 'notice') o.onNotice(e.code, { ...e.p });
        })
      : () => undefined;

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const ac of inflight.values()) ac.abort();
      inflight.clear();
      unlisten();
      unsubscribe();
    },
  };
}
