import { mkdirSync, writeFileSync } from 'node:fs';
const DIR = new URL('../test-results/latency/', import.meta.url);
/** Nearest-rank percentiles. With n < 20 the p95 is simply the maximum. */
export function stats(ms) {
  const s = ms.map((x) => Math.round(x * 10) / 10).sort((a, b) => a - b);
  const at = (q) => s[Math.max(0, Math.ceil(q * s.length) - 1)];
  return { n: s.length, p50: at(0.5), p95: at(0.95), max: s.at(-1), min: s[0], all: s.length <= 60 ? s : undefined };
}
export function save(name, data) {
  mkdirSync(DIR, { recursive: true });
  writeFileSync(new URL(`${name}.json`, DIR), JSON.stringify(data, null, 1));
  const line = (v) => (v && typeof v === 'object' && 'p50' in v ? `n=${v.n} p50=${v.p50} p95=${v.p95} max=${v.max}` : JSON.stringify(v));
  for (const [k, v] of Object.entries(data)) console.log(`  ${name} · ${k}: ${line(v)}`);
}
