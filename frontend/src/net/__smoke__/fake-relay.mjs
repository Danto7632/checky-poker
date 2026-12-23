// Local check of relay-smoke.ts (story 5-1 AC-1, kickoff L7: the tool is verified against loopback fakes only; the
// three public runs are the lead's, after the user's approval). Starts fake Nostr relays and MQTT brokers on
// 127.0.0.1 with Node built-ins only (a minimal RFC 6455 server — no package), runs the tool's smoke() against them and
// asserts each verdict and what each fake received. Exit 0 = every expectation held.
//
//   node frontend/src/net/__smoke__/fake-relay.mjs        (about 11 s: two fakes stay silent until the 5 s timeout)
//
// Not imported by anything and not a *.test.ts: CI does not run it (it opens local sockets and waits on real time).
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { smoke, table } from './relay-smoke.ts';

/** One fake server; `routes[path](conn)` gets each upgraded connection. `protocol` is echoed when asked for. */
function serve(routes, { protocol } = {}) {
  const seen = [];
  const server = createServer((_req, res) => res.writeHead(404).end());
  server.on('upgrade', (req, socket) => {
    const path = new URL(req.url, 'http://x').pathname;
    const route = routes[path];
    if (route === undefined) return socket.end('HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n');
    const accept = createHash('sha1').update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
    const asked = (req.headers['sec-websocket-protocol'] ?? '').split(',').map((s) => s.trim());
    const head = ['HTTP/1.1 101 Switching Protocols', 'Upgrade: websocket', 'Connection: Upgrade', `Sec-WebSocket-Accept: ${accept}`];
    if (protocol !== undefined && asked.includes(protocol)) head.push(`Sec-WebSocket-Protocol: ${protocol}`);
    socket.write(`${head.join('\r\n')}\r\n\r\n`);
    const conn = { path, headers: req.headers, frames: [], send: (data) => socket.write(frame(data)), closed: false };
    seen.push(conn);
    let buf = Buffer.alloc(0);
    socket.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      for (;;) {
        const f = unframe(buf);
        if (f === null) break;
        buf = buf.subarray(f.size);
        if (f.opcode === 0x8) {
          conn.closed = true;
          socket.end(frame(Buffer.from([0x03, 0xe8]), 0x8));
          return;
        }
        const data = f.opcode === 0x1 ? f.payload.toString('utf8') : f.payload;
        conn.frames.push(data);
        route(conn, data);
      }
    });
    socket.on('error', () => undefined);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ port: server.address().port, seen, close: () => server.close() })));
}

/** A server frame (never masked): text for a string, binary otherwise. */
function frame(data, opcode = typeof data === 'string' ? 0x1 : 0x2) {
  const payload = Buffer.from(data);
  const len = payload.length < 126 ? [payload.length] : [126, payload.length >> 8, payload.length & 0xff];
  return Buffer.concat([Buffer.from([0x80 | opcode, ...len]), payload]);
}

/** One masked client frame from the front of `buf`, or null when it is not all there yet. */
function unframe(buf) {
  if (buf.length < 2) return null;
  let len = buf[1] & 0x7f;
  let at = 2;
  if (len === 126) {
    if (buf.length < 4) return null;
    len = buf.readUInt16BE(2);
    at = 4;
  }
  const masked = (buf[1] & 0x80) !== 0;
  const mask = masked ? buf.subarray(at, at + 4) : null;
  at += masked ? 4 : 0;
  if (buf.length < at + len) return null;
  const payload = Buffer.from(buf.subarray(at, at + len));
  if (mask !== null) for (let i = 0; i < payload.length; i += 1) payload[i] ^= mask[i % 4];
  return { opcode: buf[0] & 0x0f, payload, size: at + len };
}

const reqId = (data) => (typeof data === 'string' && data.startsWith('["REQ"') ? JSON.parse(data)[1] : null);
const nostr = await serve({
  '/eose': (c, d) => reqId(d) !== null && c.send(JSON.stringify(['EOSE', reqId(d)])),
  '/event': (c, d) => reqId(d) !== null && c.send(JSON.stringify(['EVENT', reqId(d), { kind: 29333 }])),
  '/auth': (c, d) => reqId(d) !== null && c.send(JSON.stringify(['AUTH', 'challenge-1'])),
  '/notice': (c, d) => reqId(d) !== null && c.send(JSON.stringify(['NOTICE', 'rate limited'])),
  '/garbage': (c, d) => reqId(d) !== null && c.send('not json'),
  '/silent': () => undefined,
});
const connack = (rc) => (c, d) => typeof d !== 'string' && d[0] === 0x10 && c.send(Buffer.from([0x20, 0x02, 0x00, rc]));
const mqtt = await serve({ '/mqtt': connack(0), '/rc5': connack(5), '/silent': () => undefined }, { protocol: 'mqtt' });
const noProto = await serve({ '/mqtt': connack(0) }); // never answers the 'mqtt' subprotocol

const n = (path) => `ws://127.0.0.1:${nostr.port}${path}`;
const m = (path, port = mqtt.port, auth = '') => `ws://${auth}127.0.0.1:${port}${path}`;
const cases = [
  ['nostr', n('/eose'), true, 'EOSE'],
  ['nostr', n('/event'), true, 'EVENT'],
  ['nostr', n('/auth'), false, 'AUTH'],
  ['nostr', n('/notice'), false, 'NOTICE'],
  ['nostr', n('/garbage'), false, 'malformed'],
  ['nostr', n('/silent'), false, 'no reply (5 s)'],
  ['nostr', n('/nowhere'), false, 'error before open'],
  ['nostr', 'ws://127.0.0.1:9/', false, 'error before open'], // port 9 (discard): nothing listens
  ['mqtt', m('/mqtt'), true, 'CONNACK 0'],
  ['mqtt', m('/mqtt', mqtt.port, 'public:public@'), true, 'CONNACK 0'],
  ['mqtt', m('/rc5'), false, 'CONNACK 5'],
  ['mqtt', m('/silent'), false, 'no reply (5 s)'],
  ['mqtt', m('/mqtt', noProto.port), false, 'error before open'],
];
const results = await smoke(cases.map(([strategy, url]) => ({ strategy, url, listed: false })));
console.log(table(results));

const problems = [];
results.forEach((r, i) => {
  const [, url, pass, reply] = cases[i];
  if (r.pass !== pass || r.reply !== reply) problems.push(`${url}: got ${r.reply}/${r.pass ? 'PASS' : 'FAIL'}, want ${reply}/${pass ? 'PASS' : 'FAIL'}`);
  if (r.pass && (r.openMs === null || r.replyMs === null)) problems.push(`${url}: a pass without timings`);
});

// What the fakes received: the REQ shape and its CLOSE (Nostr); the CONNECT bytes and the DISCONNECT (MQTT).
for (const c of nostr.seen.filter((x) => x.path === '/eose' || x.path === '/event')) {
  const [req, close] = c.frames.map((f) => JSON.parse(f));
  if (!(req[0] === 'REQ' && /^cp-smoke-[0-9a-f]{8}$/.test(req[1]) && JSON.stringify(req[2]) === '{"kinds":[29333],"limit":1}')) problems.push(`nostr ${c.path}: REQ ${JSON.stringify(req)}`);
  if (!(close?.[0] === 'CLOSE' && close[1] === req[1])) problems.push(`nostr ${c.path}: no CLOSE for ${req[1]}`);
}
const okConns = mqtt.seen.filter((x) => x.path === '/mqtt');
for (const [i, c] of okConns.entries()) {
  const p = c.frames[0];
  const withAuth = i === 1;
  const idLen = p.readUInt16BE(12);
  const id = p.subarray(14, 14 + idLen).toString();
  const fixed = p[0] === 0x10 && p[1] === p.length - 2 && p.subarray(2, 8).equals(Buffer.from([0, 4, 0x4d, 0x51, 0x54, 0x54])) && p[8] === 4;
  const flags = p[9] === (withAuth ? 0xc2 : 0x02) && p.readUInt16BE(10) === 30;
  let at = 14 + idLen;
  const field = () => {
    const len = p.readUInt16BE(at);
    const s = p.subarray(at + 2, at + 2 + len).toString();
    at += 2 + len;
    return s;
  };
  const creds = withAuth ? field() === 'public' && field() === 'public' : true;
  if (!(fixed && flags && /^cpsmoke[0-9a-f]{8}$/.test(id) && creds && at === p.length)) problems.push(`mqtt CONNECT #${i}: ${p.toString('hex')}`);
  if (!(c.frames[1] instanceof Buffer && c.frames[1].equals(Buffer.from([0xe0, 0x00])))) problems.push(`mqtt #${i}: no DISCONNECT`);
  if (c.headers.authorization !== undefined) problems.push(`mqtt #${i}: user info leaked into the HTTP upgrade (Authorization header)`);
  if (c.headers['sec-websocket-protocol'] !== 'mqtt') problems.push(`mqtt #${i}: subprotocol ${c.headers['sec-websocket-protocol']}`);
}
if (okConns.length !== 2) problems.push(`mqtt: ${okConns.length} connections to /mqtt, want 2`);

for (const s of [nostr, mqtt, noProto]) s.close();
console.log(problems.length === 0 ? `fake-relay: all ${cases.length} cases as expected` : `fake-relay: ${problems.length} problem(s)\n${problems.join('\n')}`);
process.exitCode = problems.length === 0 ? 0 : 1;
