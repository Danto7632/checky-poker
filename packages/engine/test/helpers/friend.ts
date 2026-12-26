// Friend-room table helpers (story 2-1 engine tests): a Harness on a friend TableConfig that is already past
// OPENING, plus guest inputs. Guests are named by conn ('c1', 'c2' ...) with rpk 'rpk-<conn>' unless given.
import { envelope } from '../../src/protocol/envelope';
import type { Envelope, GuestMessageType, MessageBodies, TableConfig } from '../../src/protocol/messages';
import { PROTOCOL_VERSION } from '../../src/protocol/version';
import type { RoomSettings } from '../../src/protocol/view-types';
import type { Effect, Reduced } from '../../src/table/state';
import { Harness, tableConfig } from './table';

export class Friend extends Harness {
  private cseq = new Map<string, number>();

  /** `opening` keeps the room in OPENING (no relay registered yet); otherwise it starts WAITING. */
  constructor(over: Partial<RoomSettings> = {}, seed = 'friend', opening = false, config: Partial<TableConfig> = {}) {
    super({ ...tableConfig('friend', over), ...config }, seed);
    if (!opening) this.input({ t: 'ONLINE', online: true }); // OPENING -> WAITING (the relay registered)
  }

  /**
   * ux37: a guest comes in watching, then takes the first empty seat ('now'), the old one-step join. Effects of both
   * inputs, in order. A rejected, reconnecting or seatless guest only gets its G.HELLO result.
   */
  hello(conn: string, over: Partial<MessageBodies['G.HELLO']> = {}): Reduced {
    const r = this.watch(conn, over);
    const welcome = sentTo(r.effects, conn).find((e) => e.t === 'H.WELCOME');
    const free = this.table.seats.findIndex((s) => s === null);
    if (welcome === undefined || welcome.b.reconnected || free < 0 || this.table.tournament?.running === true) return r;
    const r2 = this.msg(conn, 'G.TAKE_SEAT', { seat: free, entry: 'now' });
    return { table: r2.table, effects: [...r.effects, ...r2.effects] };
  }

  /** G.HELLO only: the guest stays watching (ux37 rule 1). */
  watch(conn: string, over: Partial<MessageBodies['G.HELLO']> = {}): Reduced {
    return this.input({
      t: 'PEER_HELLO',
      conn,
      hello: { proto: PROTOCOL_VERSION, rpk: `rpk-${conn}`, nick: `N${conn}`, avatarSeed: 1, lang: 'en', ...over },
    });
  }

  /** A guest envelope with the next s of that conn (or `s`). */
  msg<T extends GuestMessageType>(conn: string, t: T, b: MessageBodies[T], s?: number): Reduced {
    const next = s ?? (this.cseq.get(conn) ?? 0) + 1;
    this.cseq.set(conn, Math.max(next, this.cseq.get(conn) ?? 0));
    return this.input({ t: 'PEER_MSG', conn, env: { ...envelope(t, next, b) } as Envelope });
  }

  gone(conn: string): Reduced {
    return this.input({ t: 'PEER_GONE', conn });
  }

  /** The seat of a conn, from the table. */
  seatOf(conn: string): number | null {
    return this.table.conns[conn]?.seat ?? null;
  }

  /** Guest `conn` acts with the current handId/turnSeq. */
  guestAct(conn: string, type: 'fold' | 'check' | 'call' | 'bet' | 'raise' | 'allin', to?: number, s?: number): Reduced {
    const hand = this.table.hand!;
    const seat = this.seatOf(conn)!;
    const action = to === undefined ? { seat, type } : { seat, type, to };
    return this.msg(conn, 'G.ACT', { handId: hand.handId, turnSeq: hand.turnSeq, action }, s);
  }
}

/** SEND effects of the last input addressed to `to` (a conn, 'local' or 'all'). */
export function sentTo(effects: Effect[], to: string): Envelope[] {
  return effects.flatMap((e) => (e.t === 'SEND' && (e.to === to || (Array.isArray(e.to) && e.to.includes(to))) ? [e.env] : []));
}

export const types = (envs: Envelope[]): string[] => envs.map((e) => (e.t === 'H.NOTICE' ? `${e.t}:${e.b.code}` : e.t));
