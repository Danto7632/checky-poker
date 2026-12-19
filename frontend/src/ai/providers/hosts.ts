// I-15 / C10: the connect-src origins the BYOK providers need, exactly byok.providers.v1 csp_connect in contract
// order (openai, gemini, anthropic, local loopback x3). Andrew's csp.contract.test.ts reads this list against
// frontend/public/_headers: the release build leaves the three loopback origins out while the local model is
// switched off (lead R2-L9), and allows nothing else besides relays and analytics. Change it only with the contract
// (ADR-0014 owns the header value).
export const PROVIDER_HOSTS = Object.freeze([
  'https://api.openai.com',
  'https://generativelanguage.googleapis.com',
  'https://api.anthropic.com',
  'http://localhost:*',
  'http://127.0.0.1:*',
  'http://[::1]:*',
] as const);
