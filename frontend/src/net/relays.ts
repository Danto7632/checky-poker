// I-13 / C10: the fixed signaling relays (ADR-0005, api.net.v1 RelayConfig). A pure module: the app's CSP test and
// the landing graph may import it through `@/net` without pulling Trystero in (module_shape, RL-07).
//
// Nostr: 5 of Trystero 0.26.0's 29 default relays, picked by measurement (story 5-1 AC-1, 2026-12-22/23): each passed
// all three smoke runs an hour apart and seated a guest alone in the two-browser test. Of Trystero's own pick for our
// appId only relay.nostrmap.net passed (two others now ask for AUTH, two did not open). MQTT: Trystero's default URL shapes,
// path and the public user info included — the transport needs the full URL, the CSP only the origin.
// The E2E relay override (window.__CHECKY_E2E__.relays, ws:// allowed) is applied by session when it builds the
// transport, never here: relayOrigins() must describe the release build's CSP.
// broker.hivemq.com refuses Node's WebSocket but works in a browser (same test), so relay-smoke.ts reports it as FAIL.
// ponytail: a fixed list of public relays nobody here runs; when joins fail in the field, re-run relay-smoke.ts and the
// two-browser test and replace the dead ones (then _headers connect-src, which csp.contract.test.ts compares).

export interface RelayList {
  nostr: readonly string[];
  mqtt: readonly string[];
}

export const RELAYS: RelayList = {
  nostr: [
    'wss://relay.nostrmap.net',
    'wss://nostr.red5d.dev',
    'wss://relay.agentry.com',
    'wss://relay.nostr.blockhenge.com',
    'wss://relay.hackshed.dev',
  ],
  mqtt: ['wss://broker.emqx.io:8084/mqtt', 'wss://public:public@public.cloud.shiftr.io', 'wss://broker.hivemq.com:8884/mqtt'],
};

/**
 * The CSP connect-src entries for RELAYS: URL.origin of each URL (drops path and user info), de-duplicated, sorted.
 * Example: 'wss://public:public@public.cloud.shiftr.io' -> 'wss://public.cloud.shiftr.io'.
 */
export function relayOrigins(): string[] {
  return [...new Set([...RELAYS.nostr, ...RELAYS.mqtt].map((u) => new URL(u).origin))].sort();
}
