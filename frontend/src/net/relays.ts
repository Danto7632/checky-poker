// I-13 / C10: the fixed signaling relays (ADR-0005, api.net.v1 RelayConfig). A pure module: the app's CSP test and
// the landing graph may import it through `@/net` without pulling Trystero in (module_shape, RL-07).
//
// Nostr: the 5 relays Trystero 0.26.0 itself would pick for appId 'checky-poker-v1'
// (shuffle(defaults, strToNum(appId)).slice(0, 5), recomputed for the story). MQTT: Trystero's default URL shapes,
// path and the public user info included — the transport needs the full URL, the CSP only the origin.
// The E2E relay override (window.__CHECKY_E2E__.relays, ws:// allowed) is applied by session when it builds the
// transport, never here: relayOrigins() must describe the release build's CSP.
// ponytail: initial list probed once from Node (2026-11-01); 5-1 picks the final list after browser probes.

export interface RelayList {
  nostr: readonly string[];
  mqtt: readonly string[];
}

export const RELAYS: RelayList = {
  nostr: [
    'wss://bendernostur.duckdns.org:8443',
    'wss://nostr.chaima.info',
    'wss://relay.bullishbounty.com',
    'wss://nos.lol',
    'wss://relay.nostrmap.net',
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
