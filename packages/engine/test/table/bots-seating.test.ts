// Story 2-1 AC-12 (US4 AC4 logic, US12 AC2, SS5 rule 7 — rule bots; LLM bots are 3-1).
// Story 4-1 review fix M-1: a bot's model id and label are measured in code points against RECORD_LIMITS, the same
// numbers and unit the protocol validator and storage's import check use.
import { describe, expect, it } from 'vitest';
import { projectView } from '../../src/projection/project';
import { envelope } from '../../src/protocol/envelope';
import { validateEnvelope } from '../../src/protocol/validate';
import { RECORD_LIMITS } from '../../src/record/limits';
import { Friend, sentTo } from '../helpers/friend';
import { llmBot, ruleBot } from '../helpers/table';

describe('AC-12 bots in a friend room', () => {
  it('waiting room: addBot takes the first empty seat at once with settings.startStack (not a hard-coded 10000)', () => {
    const f = new Friend({ startStack: 4321 });
    const r = f.cmd({ t: 'ADD_BOT', seat: null, bot: ruleBot('Rob') }, 1);
    expect(sentTo(r.effects, 'local')).toEqual([{ v: 1, t: 'H.ACK', s: 0, b: { c: 1 } }]);
    expect(f.table.seats[1]).toMatchObject({ kind: 'bot', nick: 'Rob', stack: 4321, status: 'ACTIVE' });
    expect(sentTo(r.effects, 'all')).toEqual([]); // no notice while no hand runs
  });

  it('mid-hand add: WAITING_NEXT + N-BOT-NEXT-HAND{seat, add}, dealt from the next hand', () => {
    const f = new Friend();
    f.hello('c1');
    f.cmd({ t: 'START' });
    const r = f.cmd({ t: 'ADD_BOT', seat: null, bot: ruleBot('Late') }, 2);
    const seat = f.table.seats.findIndex((s) => s?.nick === 'Late');
    expect(f.table.seats[seat]).toMatchObject({ status: 'WAITING_NEXT' });
    expect(sentTo(r.effects, 'all')).toEqual([{ v: 1, t: 'H.NOTICE', s: 0, b: { code: 'N-BOT-NEXT-HAND', p: { seat, change: 'add' } } }]);
    expect(f.table.hand!.seats.some((p) => p.seat === seat)).toBe(false);
    f.playUntil((t) => t.handNo === 2);
    expect(f.table.hand!.seats.some((p) => p.seat === seat)).toBe(true);
  });

  it('mid-hand remove of a dealt bot: it plays the hand out, N-BOT-NEXT-HAND{seat, remove}, gone at hand end; between hands it goes at once', () => {
    const f = new Friend();
    f.cmd({ t: 'ADD_BOT', seat: null, bot: ruleBot('Bye') });
    f.cmd({ t: 'START' });
    const r = f.cmd({ t: 'REMOVE_BOT', seat: 1 }, 3);
    expect(sentTo(r.effects, 'all')).toEqual([{ v: 1, t: 'H.NOTICE', s: 0, b: { code: 'N-BOT-NEXT-HAND', p: { seat: 1, change: 'remove' } } }]);
    expect(f.table.seats[1]).toMatchObject({ leaving: true });
    f.playUntil((t) => t.phase !== 'IN_HAND');
    expect(f.table.seats[1]).toBeNull();
    f.cmd({ t: 'ADD_BOT', seat: null, bot: ruleBot('Two') });
    f.cmd({ t: 'REMOVE_BOT', seat: 1 }, 4);
    expect(f.table.seats[1]).toBeNull();
  });

  it('capacity_rule: a full table (seats + waiting list) answers addBot E-ROOM-SEATS-FULL; updateBot changes spec and label', () => {
    const f = new Friend({ seatCount: 3 });
    f.hello('c1');
    f.cmd({ t: 'START' });
    f.hello('w1'); // the last free seat is promised to the waiting guest
    const before = f.table;
    const r = f.cmd({ t: 'ADD_BOT', seat: null, bot: ruleBot('NoRoom') }, 5);
    expect(r.table).toBe(before);
    expect(sentTo(r.effects, 'local')).toEqual([{ v: 1, t: 'H.NACK', s: 0, b: { c: 5, code: 'E-ROOM-SEATS-FULL' } }]);
    const g = new Friend();
    g.cmd({ t: 'ADD_BOT', seat: null, bot: ruleBot('Old') });
    g.cmd({ t: 'UPDATE_BOT', seat: 1, bot: { ...ruleBot('New'), style: 'tight' } }, 6);
    expect(g.table.seats[1]).toMatchObject({ nick: 'New', bot: { style: 'tight', label: 'New' } });
    g.cmd({ t: 'UPDATE_BOT', seat: 0, bot: ruleBot('Me') }, 7); // the host seat is not a bot
    expect(g.errors()).toEqual(['E-ROOM-BAD-TRANSITION']);
  });

  it('M-1: a model id of RECORD_LIMITS.model code points is seated (a non-BMP character counts once) and its view passes the protocol; one more is refused on both', () => {
    const f = new Friend();
    const atCap = `${'x'.repeat(RECORD_LIMITS.model - 1)}🂡`; // 100 code points, 101 UTF-16 units
    f.cmd({ t: 'ADD_BOT', seat: null, bot: llmBot('Long', { provider: 'openai', model: atCap }) }, 1);
    expect(f.table.seats[1]).toMatchObject({ kind: 'bot', bot: { model: atCap } });
    const view = projectView(f.table, { kind: 'seat', seat: 0 });
    expect(() => validateEnvelope(envelope('H.VIEW', 1, { view }), 'to_guest')).not.toThrow();

    const over = `${atCap}x`;
    const r = f.cmd({ t: 'ADD_BOT', seat: null, bot: llmBot('Over', { provider: 'openai', model: over }) }, 2);
    expect(sentTo(r.effects, 'local')).toEqual([{ v: 1, t: 'H.NACK', s: 0, b: { c: 2, code: 'E-ENG-INVALID-INIT' } }]);
    // The same value in a view from another build is refused at the trust boundary.
    const tampered = { ...view, seats: view.seats.map((s) => (s.seat === 1 && s.occupant?.bot ? { ...s, occupant: { ...s.occupant, bot: { ...s.occupant.bot, model: over } } } : s)) };
    expect(() => validateEnvelope(envelope('H.VIEW', 1, { view: tampered as typeof view }), 'to_guest')).toThrowError(expect.objectContaining({ code: 'E-PROTO-MALFORMED' }));
  });

  // Re-review 4-1 r2 m-5 N2: the label cap in validBotSpec had no test. A 25-code-point label seated here would make
  // every view of the room fail the protocol's strMax(24) — this device's too — and stop the room.
  it('m-5 N2: a label of RECORD_LIMITS.name code points (32 UTF-16 units) is seated and its view passes; one more is refused', () => {
    const f = new Friend();
    const atCap = 'コーチ🂡'.repeat(6); // 24 code points, 30 UTF-16 units
    expect([[...atCap].length, atCap.length]).toEqual([RECORD_LIMITS.name, 30]);
    f.cmd({ t: 'ADD_BOT', seat: null, bot: llmBot(atCap) }, 1);
    expect(f.table.seats[1]).toMatchObject({ kind: 'bot', bot: { label: atCap } });
    expect(() => validateEnvelope(envelope('H.VIEW', 1, { view: projectView(f.table, { kind: 'seat', seat: 0 }) }), 'to_guest')).not.toThrow();
    const r = f.cmd({ t: 'ADD_BOT', seat: null, bot: llmBot(`${atCap}x`) }, 2);
    expect(sentTo(r.effects, 'local')).toEqual([{ v: 1, t: 'H.NACK', s: 0, b: { c: 2, code: 'E-ENG-INVALID-INIT' } }]);
    expect(f.table.seats.filter((s) => s?.kind === 'bot')).toHaveLength(1);
  });
});
