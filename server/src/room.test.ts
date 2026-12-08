import { describe, expect, it } from 'vitest';
import { BIN, PHOTO_HEADER, fireAt, type ServerMsg } from '@together/shared';
import { RoomLogic, type Clock, type Conn } from './room';

class FakeClock implements Clock {
  t = 1_000_000;
  private q: { at: number; fn: () => void; id: number }[] = [];
  private n = 0;
  now = () => this.t;
  setTimeout = (fn: () => void, ms: number) => {
    const id = ++this.n;
    this.q.push({ at: this.t + ms, fn, id });
    return id;
  };
  clearTimeout = (id: unknown) => {
    this.q = this.q.filter((x) => x.id !== id);
  };
  advance(ms: number) {
    const end = this.t + ms;
    for (;;) {
      this.q.sort((a, b) => a.at - b.at);
      const next = this.q[0];
      if (!next || next.at > end) break;
      this.q.shift();
      this.t = next.at;
      next.fn();
    }
    this.t = end;
  }
}

class FakeConn implements Conn {
  json: ServerMsg[] = [];
  bin: Uint8Array[] = [];
  closed: number | null = null;
  send(d: string | ArrayBuffer) {
    if (typeof d === 'string') this.json.push(JSON.parse(d));
    else this.bin.push(new Uint8Array(d));
  }
  close(code?: number) {
    this.closed = code ?? 1000;
  }
  last<T extends ServerMsg['t']>(t: T) {
    return [...this.json].reverse().find((m) => m.t === t) as Extract<ServerMsg, { t: T }> | undefined;
  }
}

function setup() {
  const clock = new FakeClock();
  const room = new RoomLogic('ABCDEF', clock, () => 0.42);
  const a = new FakeConn(), b = new FakeConn();
  const say = (c: FakeConn, m: object) => room.message(c, JSON.stringify(m));
  say(a, { t: 'hello', session: 'sa', tz: 'Asia/Seoul', name: 'Ana' });
  say(b, { t: 'hello', session: 'sb', tz: 'Europe/Berlin', name: 'Ben' });
  /** Advance time like real clients do: both keep pinging every 10 s. */
  const live = (ms: number) => {
    for (let left = ms; left > 0; left -= 5000) {
      clock.advance(Math.min(5000, left));
      say(a, { t: 'ping', t0: 0 });
      say(b, { t: 'ping', t0: 0 });
    }
  };
  return { clock, room, a, b, say, live };
}

function photo(shot: number, ci = 0, cn = 1, bytes = 10) {
  const u = new Uint8Array(PHOTO_HEADER + bytes);
  u.set([BIN.PHOTO, 1, shot, ci, cn, 0xff]);
  return u;
}

describe('RoomLogic', () => {
  it('seats two people and moves to NAMES', () => {
    const { room, a } = setup();
    expect(room.state.players.map((p) => p.name)).toEqual(['Ana', 'Ben']);
    expect(room.state.scene).toBe('NAMES');
    expect(a.last('state')?.state.players).toHaveLength(2);
  });

  it('turns a third person away but lets them take an empty seat', () => {
    const { room, b, say } = setup();
    const c = new FakeConn();
    say(c, { t: 'hello', session: 'sc', tz: 'UTC' });
    expect(c.last('error')?.code).toBe('full');
    expect(c.closed).toBe(4001);
    room.close(b);
    const d = new FakeConn();
    say(d, { t: 'hello', session: 'sd', tz: 'UTC' });
    expect(d.last('welcome')).toBeTruthy();
    expect(room.state.players[1].connected).toBe(true);
  });

  it('a rejoin with the same session replaces the old socket', () => {
    const { room, a, say } = setup();
    const a2 = new FakeConn();
    say(a2, { t: 'hello', session: 'sa', tz: 'UTC' });
    expect(a.closed).toBe(4002);
    expect(room.state.players).toHaveLength(2);
  });

  it('walks the scenes and runs a synchronised shoot', () => {
    const { clock, room, a, b, say, live } = setup();
    say(a, { t: 'next' }); // NAMES -> LAYOUT
    say(b, { t: 'layout', layout: 'duo' });
    expect(room.state.strip).toHaveLength(2);
    say(a, { t: 'next' }); // -> THEME
    say(a, { t: 'theme', theme: 'sky' });
    say(a, { t: 'next' }); // -> BOOTH
    expect(room.state.scene).toBe('BOOTH');
    say(a, { t: 'ready', on: true });
    expect(room.state.shoot).toBeNull();
    say(b, { t: 'ready', on: true });
    const plan = room.state.shoot!;
    expect(plan.shots).toBe(4); // 2 slots + 2 spares
    expect(plan.prompts).toHaveLength(4);

    // Both send every shot; partner gets each relayed with the sender stamped.
    for (let i = 0; i < plan.shots; i++) {
      room.message(a, photo(i));
      room.message(b, photo(i));
    }
    expect(b.bin.filter((u) => u[0] === BIN.PHOTO).every((u) => u[5] === 0)).toBe(true);
    expect(a.bin.filter((u) => u[0] === BIN.PHOTO).every((u) => u[5] === 1)).toBe(true);
    expect(room.state.scene).toBe('PICK');
    expect(room.state.strip).toEqual([0, 1]);
    live(60_000); // no stray timers fire into the next scene
    expect(room.state.scene).toBe('PICK');
  });

  it('chases missing photos, then moves on after the grace period', () => {
    const { clock, room, a, b, say, live } = setup();
    say(a, { t: 'next' });
    say(a, { t: 'next' });
    say(a, { t: 'next' });
    say(a, { t: 'ready', on: true });
    say(b, { t: 'ready', on: true });
    const plan = room.state.shoot!;
    for (let i = 0; i < plan.shots; i++) room.message(a, photo(i));
    for (let i = 0; i < plan.shots - 1; i++) room.message(b, photo(i));
    live(fireAt(plan, plan.shots - 1) - clock.t + 3001);
    expect(b.json.filter((m) => m.t === 'need').map((m) => (m as { shot: number }).shot)).toEqual([plan.shots - 1]);
    expect(room.state.scene).toBe('BOOTH');
    live(20_000);
    expect(room.state.scene).toBe('PICK');
    // A late photo still lands after the room moved on.
    room.message(b, photo(plan.shots - 1));
    expect(room.state.got[1][plan.shots - 1]).toBe(true);
  });

  it('reassembles chunked photos before counting them', () => {
    const { room, a, b, say } = setup();
    say(a, { t: 'next' });
    say(a, { t: 'next' });
    say(a, { t: 'next' });
    say(a, { t: 'ready', on: true });
    say(b, { t: 'ready', on: true });
    room.message(a, photo(0, 0, 2));
    expect(room.state.got[0][0]).toBe(false);
    room.message(a, photo(0, 1, 2));
    expect(room.state.got[0][0]).toBe(true);
  });

  it('aborts the shoot if someone drops mid-way', () => {
    const { room, a, b, say } = setup();
    say(a, { t: 'next' });
    say(a, { t: 'next' });
    say(a, { t: 'next' });
    say(a, { t: 'ready', on: true });
    say(b, { t: 'ready', on: true });
    expect(room.state.shoot).not.toBeNull();
    room.close(b);
    expect(room.state.shoot).toBeNull();
    expect(room.state.players.every((p) => !p.ready)).toBe(true);
  });

  it('drops a silent socket after the idle timeout but keeps a pinging one', () => {
    const { clock, room, a, b, say } = setup();
    for (let t = 0; t < 6; t++) {
      clock.advance(10_000);
      say(a, { t: 'ping', t0: 1 });
    }
    expect(room.state.players[0].connected).toBe(true);
    expect(room.state.players[1].connected).toBe(false);
    expect(b.closed).toBe(4003);
  });

  it('validates and relays decoration ops with limits', () => {
    const { room, a, b, say } = setup();
    // jump straight to DECORATE (the scene walk is covered above)
    (room.state as { scene: string }).scene = 'DECORATE';
    say(a, { t: 'deco', op: { op: 'add', item: { id: 's1', type: 'sticker', k: 'heart', x: 0.5, y: 0.5, s: 0.2, r: 0 } } });
    expect(b.last('decoOp')?.op).toMatchObject({ op: 'add' });
    say(a, { t: 'deco', op: { op: 'add', item: { id: 's2', type: 'sticker', k: 'not-a-sticker', x: 0.5, y: 0.5, s: 0.2, r: 0 } } });
    expect(room.decorations).toHaveLength(1);
    say(b, { t: 'deco', op: { op: 'update', id: 's1', patch: { x: 9, s: 0.3 } } });
    expect(room.decorations[0]).toMatchObject({ x: 1.2, s: 0.3 });
    for (let i = 0; i < 45; i++)
      say(a, { t: 'deco', op: { op: 'add', item: { id: `x${i}`, type: 'sticker', k: 'star', x: 0.1, y: 0.1, s: 0.1, r: 0 } } });
    expect(room.decorations.filter((d) => d.type === 'sticker')).toHaveLength(40);
    expect(a.last('error')?.code).toBe('limit');
  });
  it('relays validated cursors to the partner only, with a throttle that clicks skip', () => {
    const { clock, room, a, b, say } = setup();
    const cursors = (c: FakeConn) => c.json.filter((m) => m.t === 'cursor');
    (room.state as { scene: string }).scene = 'LOBBY';
    say(a, { t: 'cursor', a: 'main', x: 0.5, y: 0.5, mx: 0.5, my: 0.5 });
    expect(cursors(b)).toHaveLength(0); // not in the lobby

    (room.state as { scene: string }).scene = 'PICK';
    say(a, { t: 'cursor', a: 'shot:3', x: 0.2, y: 9, mx: 0.5, my: -7 });
    expect(b.last('cursor')).toMatchObject({ a: 'shot:3', x: 0.2, y: 2, my: -1 });
    expect(b.last('cursor')?.c).toBeUndefined();
    expect(cursors(a)).toHaveLength(0); // never echoed back

    clock.advance(5);
    say(a, { t: 'cursor', a: 'shot:3', x: 0.3, y: 0.3, mx: 0.5, my: 0.5 }); // too soon: held back…
    say(a, { t: 'cursor', a: 'shot:4', x: 0.4, y: 0.4, mx: 0.5, my: 0.5 }); // …and replaced by the newer one
    expect(cursors(b)).toHaveLength(1);
    clock.advance(25);
    expect(cursors(b)).toHaveLength(2); // the resting spot still arrives
    expect(b.last('cursor')).toMatchObject({ a: 'shot:4', x: 0.4 });
    clock.advance(5);
    say(a, { t: 'cursor', a: 'shot:5', x: 0.1, y: 0.1, mx: 0.5, my: 0.5 }); // held…
    say(a, { t: 'cursor', a: 'shot:3', x: 0.3, y: 0.3, mx: 0.5, my: 0.5, c: true }); // …a click goes now and wins
    expect(cursors(b)).toHaveLength(3);
    expect(b.last('cursor')).toMatchObject({ a: 'shot:3', c: true });
    clock.advance(50);
    expect(cursors(b)).toHaveLength(3); // the older held move was dropped

    clock.advance(100);
    say(a, { t: 'cursor', a: 'div0>button1', x: NaN, y: 0, mx: 0, my: 0 }); // non-finite
    say(a, { t: 'cursor', a: '<img onerror>', x: 0, y: 0, mx: 0, my: 0 }); // bad key
    say(a, { t: 'cursor', a: 'x'.repeat(200), x: 0, y: 0, mx: 0, my: 0 }); // too long
    expect(cursors(b)).toHaveLength(3);
    say(a, { t: 'cursor', a: '', x: 0, y: 0, mx: 0, my: 0 }); // hide
    expect(b.last('cursor')).toMatchObject({ a: '' });
  });

  // ---------------------------------------------------------------- retakes (tester bugs)
  /** Walks to PICK with every photo in; photo bytes carry `tag` so replacements can be told apart. */
  function shootToPick() {
    const t = setup();
    const { room, a, b, say } = t;
    say(a, { t: 'next' });
    say(a, { t: 'next' });
    say(a, { t: 'next' });
    say(a, { t: 'ready', on: true });
    say(b, { t: 'ready', on: true });
    const plan = room.state.shoot!;
    for (let i = 0; i < plan.shots; i++) {
      room.message(a, photo(i));
      room.message(b, photo(i));
    }
    expect(room.state.scene).toBe('PICK');
    return { ...t, shots: plan.shots };
  }
  const tagged = (shot: number, tag: number) => {
    const u = photo(shot);
    u[PHOTO_HEADER] = tag;
    return u;
  };

  it('retakes a single shot and keeps every other photo and the picks', () => {
    const { room, a, b, say, shots } = shootToPick();
    say(a, { t: 'slot', slot: 3, shot: 5 });
    const strip = [...room.state.strip];
    const run = room.state.run;
    say(a, { t: 'retake', shot: 2 });
    expect(room.state.scene).toBe('BOOTH');
    expect(room.state.retake).toEqual({ from: 'PICK', shot: 2 });
    say(a, { t: 'ready', on: true });
    say(b, { t: 'ready', on: true });
    const plan = room.state.shoot!;
    expect(plan).toMatchObject({ shots: 1, only: 2, run });
    expect(plan.prompts).toHaveLength(1);
    // Another shot's photo is refused during a single redo.
    room.message(a, tagged(0, 9));
    expect(b.bin.at(-1)![PHOTO_HEADER]).not.toBe(9);
    room.message(a, tagged(2, 7));
    room.message(b, tagged(2, 7));
    expect(room.state.scene).toBe('PICK');
    expect(room.state.retake).toBeNull();
    expect(room.state.strip).toEqual(strip);
    expect(room.state.run).toBe(run);
    expect(room.state.got.every((row) => row.length === shots && row.every(Boolean))).toBe(true);
    // A reconnecting device gets the new shot 2 and the untouched others.
    const a2 = new FakeConn();
    say(a2, { t: 'hello', session: 'sa', tz: 'UTC' });
    const replay = a2.bin.filter((u) => u[0] === BIN.PHOTO);
    expect(replay).toHaveLength(shots * 2);
    expect(replay.filter((u) => u[2] === 2).every((u) => u[PHOTO_HEADER] === 7)).toBe(true);
  });

  it('Back from the booth after a retake returns to the photos untouched', () => {
    const { room, a, say, shots } = shootToPick();
    const strip = [...room.state.strip];
    say(a, { t: 'retake', shot: 1 });
    say(a, { t: 'back' });
    expect(room.state.scene).toBe('PICK');
    expect(room.state.strip).toEqual(strip);
    expect(room.state.retake).toBeNull();

    say(a, { t: 'retake' }); // retake all, then change your mind
    expect(room.state.retake).toEqual({ from: 'PICK', shot: null });
    say(a, { t: 'back' });
    expect(room.state.scene).toBe('PICK');
    expect(room.state.got.every((row) => row.length === shots && row.every(Boolean))).toBe(true);
    const a2 = new FakeConn();
    say(a2, { t: 'hello', session: 'sa', tz: 'UTC' });
    expect(a2.bin.filter((u) => u[0] === BIN.PHOTO)).toHaveLength(shots * 2);
  });

  it('a full retake clears photos and decorations only when the new shoot starts', () => {
    const { room, a, b, say } = shootToPick();
    say(a, { t: 'next' }); // FILTER
    say(a, { t: 'next' }); // DECORATE
    say(a, { t: 'deco', op: { op: 'add', item: { id: 'd1', type: 'sticker', k: 'heart', x: 0.5, y: 0.5, s: 0.2, r: 0 } } });
    expect(room.decorations).toHaveLength(1);
    say(a, { t: 'retake' });
    expect(room.decorations).toHaveLength(1);
    say(a, { t: 'back' });
    expect(room.state.scene).toBe('DECORATE');
    say(a, { t: 'retake' });
    const run = room.state.run;
    say(a, { t: 'ready', on: true });
    say(b, { t: 'ready', on: true });
    expect(room.state.run).toBe(run + 1);
    expect(room.decorations).toHaveLength(0);
    expect(room.state.retake).toBeNull();
  });

  it('a dropped connection during a single redo keeps every photo', () => {
    const { room, a, b, say, shots } = shootToPick();
    say(a, { t: 'retake', shot: 0 });
    say(a, { t: 'ready', on: true });
    say(b, { t: 'ready', on: true });
    room.close(b);
    expect(room.state.shoot).toBeNull();
    expect(room.state.scene).toBe('BOOTH');
    expect(room.state.got.every((row) => row.length === shots && row.every(Boolean))).toBe(true);
    say(a, { t: 'back' });
    expect(room.state.scene).toBe('PICK');
  });

  it('rejects bad single retakes', () => {
    const { room, a, say, shots } = shootToPick();
    for (const shot of [-1, shots, 1.5, '2']) {
      say(a, { t: 'retake', shot });
      expect(room.state.scene).toBe('PICK');
    }
  });

  it('a returning person with a new tab gets their own seat back, not their partner’s', () => {
    const { room, a, b, say } = setup();
    room.close(b); // Ben's connection drops on the first screen
    room.close(a); // Ana leaves too
    const a2 = new FakeConn();
    say(a2, { t: 'hello', session: 'new-tab', tz: 'UTC', name: 'ana ' }); // new session, saved name
    expect(room.state.players.map((p) => [p.name, p.connected])).toEqual([['Ana', true], ['Ben', false]]);
    const b2 = new FakeConn();
    say(b2, { t: 'hello', session: 'other', tz: 'UTC', name: 'Ben' });
    expect(room.state.players.map((p) => p.connected)).toEqual([true, true]);
    expect(a2.last('welcome')!.you).toBe(room.state.players[0].id);
    expect(b2.last('welcome')!.you).toBe(room.state.players[1].id);
  });
});
