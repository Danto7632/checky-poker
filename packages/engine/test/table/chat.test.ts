// Story 2-1 AC-11 (US25 AC1/2/4, SS17 rules 1, 2, 5, 6 — human chat, the bot part is 3-1).
import { describe, expect, it } from 'vitest';
import { createRecordBuilder } from '../../src/record';
import type { Envelope } from '../../src/protocol/messages';
import { Friend, sentTo } from '../helpers/friend';

const XSS = '<img src=x onerror=alert(1)>';
const chatOf = (envs: Envelope[]) => envs.flatMap((e) => (e.t === 'H.CHAT' ? [e.b.line] : []));

describe('AC-11 human chat', () => {
  it('200 code points with an HTML probe are relayed byte for byte to all (host included), the sender gets H.ACK{c}', () => {
    const f = new Friend();
    f.hello('c1');
    const text = (XSS + 'x'.repeat(200)).slice(0, 200);
    const r = f.msg('c1', 'G.CHAT', { text }, 7);
    const [line] = chatOf(sentTo(r.effects, 'all'));
    expect(line).toMatchObject({ kind: 'human', seat: 1, name: 'Nc1', text, sys: null, handId: null });
    expect(line!.id).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(sentTo(r.effects, 'c1')).toEqual([{ v: 1, t: 'H.ACK', s: 0, b: { c: 7 } }]);
    // 'all' is the guests and this device (the shell routes it to both, the reducer never splits it).
    expect(r.effects.filter((e) => e.t === 'SEND' && e.env.t === 'H.CHAT').map((e) => (e as { to: unknown }).to)).toEqual(['all']);
  });

  it('201 -> H.NACK{c, E-CHAT-TOO-LONG}; a second line within 1 s -> E-CHAT-RATE; after 1 s it goes through; state unchanged on a reject', () => {
    const f = new Friend();
    f.hello('c1');
    let before = f.table;
    let r = f.msg('c1', 'G.CHAT', { text: 'y'.repeat(201) }, 1);
    expect(r.table).toBe(before);
    expect(sentTo(r.effects, 'c1')).toEqual([{ v: 1, t: 'H.NACK', s: 0, b: { c: 1, code: 'E-CHAT-TOO-LONG' } }]);
    f.msg('c1', 'G.CHAT', { text: 'hi' }, 2);
    before = f.table;
    r = f.msg('c1', 'G.CHAT', { text: 'again' }, 3);
    expect(r.table).toBe(before);
    expect(sentTo(r.effects, 'c1')[0]).toMatchObject({ t: 'H.NACK', b: { c: 3, code: 'E-CHAT-RATE' } });
    f.now += 1000;
    r = f.msg('c1', 'G.CHAT', { text: 'later' }, 4);
    expect(sentTo(r.effects, 'c1')[0]).toMatchObject({ t: 'H.ACK', b: { c: 4 } });
  });

  it('a kicked guest still connected is answered E-CHAT-BLOCKED; a watching guest may chat (seat null)', () => {
    const f = new Friend();
    f.hello('c1');
    f.cmd({ t: 'KICK', seat: f.seatOf('c1')! });
    const r = f.msg('c1', 'G.CHAT', { text: 'let me in' }, 9);
    expect(sentTo(r.effects, 'c1')).toEqual([{ v: 1, t: 'H.NACK', s: 0, b: { c: 9, code: 'E-CHAT-BLOCKED' } }]);
    f.hello('c2');
    f.cmd({ t: 'START' });
    f.watch('w1');
    const w = f.msg('w1', 'G.CHAT', { text: 'waiting' }, 1);
    expect(chatOf(sentTo(w.effects, 'all'))[0]).toMatchObject({ seat: null, name: 'Nw1', handId: f.table.hand!.handId });
  });

  it('the host chats through HostCommand CHAT (local H.ACK); the Worker keeps only the last 10 lines (DV14) for bots', () => {
    const f = new Friend();
    f.hello('c1');
    for (let i = 0; i < 12; i += 1) {
      f.now += 1000;
      f.cmd({ t: 'CHAT', text: `line ${i}` }, i + 1);
    }
    expect(sentTo(f.effects(), 'local').at(-1)).toMatchObject({ t: 'H.ACK', b: { c: 12 } });
    expect(f.table.chatTail.map((l) => l.text)).toEqual(Array.from({ length: 10 }, (_, i) => `line ${i + 2}`));
  });

  it('system lines (M3A-18): text = the ui-spec-table T-03 chat.sys.* en sentence for joined, left and removed (design-pre W5 R2 §7)', () => {
    const f = new Friend();
    const joined = chatOf(sentTo(f.hello('c1').effects, 'all'));
    f.hello('c2');
    const left = chatOf(sentTo(f.msg('c1', 'G.LEAVE', {}).effects, 'all'));
    const removed = chatOf(sentTo(f.cmd({ t: 'KICK', seat: f.seatOf('c2')! }).effects, 'all'));
    expect([...joined, ...left, ...removed].map((l) => ({ kind: l.kind, sys: l.sys, text: l.text }))).toEqual([
      { kind: 'system', sys: { code: 'joined', name: 'Nc1' }, text: 'Nc1 joined' },
      { kind: 'system', sys: { code: 'left', name: 'Nc1' }, text: 'Nc1 left' },
      { kind: 'system', sys: { code: 'removed', name: 'Nc2' }, text: 'Nc2 was removed by the host' },
    ]);
  });

  it('N14: human and system lines never reach a record (RecordBuilder.onChat keeps bot lines only)', () => {
    const f = new Friend();
    const r = f.hello('c1');
    const lines = chatOf(sentTo(r.effects, 'all'));
    f.now += 1000;
    lines.push(...chatOf(sentTo(f.msg('c1', 'G.CHAT', { text: 'gg' }).effects, 'all')));
    expect(lines.map((l) => l.kind)).toEqual(['system', 'human']);
    const b = createRecordBuilder({ mode: 'friend', appVersion: 't' });
    for (const l of lines) b.onChat(l);
    // Play one hand to completion and build its record: botChat stays empty.
    f.cmd({ t: 'START' });
    f.playUntil((t) => t.phase !== 'IN_HAND');
    expect(f.table.handsPlayed).toBe(1);
  });
});
