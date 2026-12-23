// Minimal loopback Nostr relay for the MS-R2 friend-room runs (no public relay is ever contacted).
// Handles exactly what Trystero's nostr strategy sends: EVENT (ack OK, fan out live), REQ (filters: kinds, #x,
// since — answered with EOSE, then live delivery), CLOSE. Ephemeral kinds are never stored (like a real relay).
// Usage: node relay.mjs <port> <logfile>
import { WebSocketServer } from 'ws';
import { appendFileSync } from 'node:fs';

const port = Number(process.argv[2] ?? 7447);
const logFile = process.argv[3];
const log = (s) => { if (logFile) appendFileSync(logFile, `${new Date().toISOString()} ${s}\n`); };
const wss = new WebSocketServer({ host: '127.0.0.1', port });
let conns = 0, events = 0, reqs = 0;
const clients = new Set();

const matches = (f, ev) => {
  if (Array.isArray(f.kinds) && !f.kinds.includes(ev.kind)) return false;
  if (Array.isArray(f['#x'])) {
    const xs = ev.tags.filter((t) => t[0] === 'x').map((t) => t[1]);
    if (!xs.some((x) => f['#x'].includes(x))) return false;
  }
  return true;
};

wss.on('connection', (ws, req) => {
  conns += 1;
  const c = { ws, subs: new Map(), origin: req.headers.origin ?? '' };
  clients.add(c);
  log(`open #${conns} origin=${c.origin}`);
  ws.on('message', (data) => {
    let m;
    try { m = JSON.parse(String(data)); } catch { return; }
    if (!Array.isArray(m)) return;
    if (m[0] === 'EVENT' && m[1] && typeof m[1] === 'object') {
      events += 1;
      const ev = m[1];
      ws.send(JSON.stringify(['OK', ev.id, true, '']));
      for (const o of clients) for (const [subId, filters] of o.subs) {
        if (filters.some((f) => matches(f, ev)) && o.ws.readyState === 1) o.ws.send(JSON.stringify(['EVENT', subId, ev]));
      }
    } else if (m[0] === 'REQ') {
      reqs += 1;
      c.subs.set(m[1], m.slice(2));
      ws.send(JSON.stringify(['EOSE', m[1]]));
    } else if (m[0] === 'CLOSE') {
      c.subs.delete(m[1]);
    }
  });
  ws.on('close', () => { clients.delete(c); log(`close (open now ${clients.size})`); });
});
setInterval(() => log(`stats conns=${conns} open=${clients.size} events=${events} reqs=${reqs}`), 10000).unref();
log(`listening 127.0.0.1:${port}`);
console.log(`relay listening 127.0.0.1:${port}`);
