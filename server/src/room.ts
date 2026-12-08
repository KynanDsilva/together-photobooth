import {
  BIN, CURSOR_KEY_MAX, CURSOR_KEY_RE, CURSOR_MIN_GAP_MS, FILTERS, LAYOUTS, PHOTO, PHOTO_HEADER, PLAYER_COLORS, PREVIEW_HEADER, ROOM_CAPACITY, SHOT_DELAYS,
  SHOT_GAP_MS, SHOT_GRACE_MS, SHOT_LEAD_MS, THEMES,
  applyDecoPatch, cleanDecoItem, cleanDecoPatch, cleanName, decoFull, fireAt, isHexColor, pickPrompts, shotIndex, shotsFor, slotsFor,
  type ClientMsg, type DecoItem, type DecoOp, type ErrorCode, type Player, type PlayerColor, type RoomState,
  type Scene, type ServerMsg, type ShotPlan,
} from '@together/shared';

/** One WebSocket, as the room sees it. */
export interface Conn {
  send(data: string | ArrayBuffer): void;
  close(code?: number, reason?: string): void;
}
export interface Clock {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}
export const realClock: Clock = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

type Seat = {
  player: Player; session: string; conn: Conn | null;
  /** Cursor throttle: when the last cursor went out, and the newest one waiting for the gap. */
  cursorAt?: number; cursorNext?: ServerMsg | null; cursorTimer?: unknown;
};
type StoredPhoto = { chunks: (Uint8Array | null)[]; have: number; done: boolean; take: number };

const BACK: Partial<Record<Scene, Scene>> = {
  LAYOUT: 'NAMES', THEME: 'LAYOUT', BOOTH: 'THEME', FILTER: 'PICK', DECORATE: 'FILTER', DONE: 'DECORATE',
};
/** A socket that has sent nothing (clients ping every 10 s) for this long is treated as gone. */
export const IDLE_TIMEOUT_MS = 40_000;
/** Cap on photo bytes held per room (6 shots × 2 people × a few hundred KB fits comfortably). */
const MAX_PHOTO_BYTES = 48 * 1024 * 1024;

/**
 * The whole room: seats, the scene machine, the synchronised shoot, photo relay and the shared
 * decoration layer. Transport-agnostic — the Durable Object feeds it sockets; tests feed it fakes.
 */
export class RoomLogic {
  readonly state: RoomState;
  private seats: Seat[] = [];
  private bySocket = new Map<Conn, Seat>();
  private deco: DecoItem[] = [];
  private photos = new Map<string, StoredPhoto>(); // `${player}:${shot}`
  private photoBytes = 0;
  private plan: ShotPlan | null = null; // the last shoot's plan (outlives state.shoot for late photos)
  private take = 0; // counts every shoot, single-shot retakes included
  private setShots = 0; // shots in the current photo set (a single-shot retake keeps the set)
  private timer: unknown = null;
  private lastSeen = new Map<Conn, number>();
  private sweeper: unknown = null;

  constructor(code: string, private clock: Clock = realClock, private rand: () => number = Math.random) {
    this.state = {
      code, scene: 'LOBBY', players: [], layout: 'vertical', theme: 'strawberry', custom: { bg: null, fg: null },
      delay: 3, shoot: null, run: 0, got: [], strip: [null, null, null, null], filter: 'none', shotAt: null,
      retake: null,
    };
  }

  /** True when nobody is connected (the host may drop the room). */
  get idle() {
    return this.seats.every((s) => !s.conn);
  }

  // ------------------------------------------------------------ transport entry points
  close(conn: Conn) {
    this.lastSeen.delete(conn);
    const seat = this.bySocket.get(conn);
    this.bySocket.delete(conn);
    if (!seat || seat.conn !== conn) return;
    seat.conn = null;
    seat.player.connected = false;
    seat.player.ready = false;
    if (this.state.scene === 'BOOTH' && this.state.shoot) this.abortShoot();
    this.broadcastState();
  }

  message(conn: Conn, data: string | ArrayBuffer | Uint8Array) {
    this.lastSeen.set(conn, this.clock.now());
    this.startSweeper();
    if (typeof data === 'string') {
      let msg: ClientMsg;
      try {
        msg = JSON.parse(data);
      } catch {
        return;
      }
      if (msg && typeof msg === 'object') this.onJson(conn, msg);
    } else {
      this.onBinary(conn, data instanceof Uint8Array ? data : new Uint8Array(data));
    }
  }

  /**
   * Half-open sockets (a phone that lost signal, a dev proxy that never forwards the close) would
   * otherwise keep a seat "connected" forever and stall the booth.
   */
  private startSweeper() {
    if (this.sweeper !== null) return;
    this.sweeper = this.clock.setTimeout(() => {
      this.sweeper = null;
      const now = this.clock.now();
      for (const [conn, t] of this.lastSeen) {
        if (now - t > IDLE_TIMEOUT_MS) {
          this.close(conn);
          conn.close(4003, 'idle');
        }
      }
      if (this.lastSeen.size) this.startSweeper();
    }, 10_000);
  }

  // ------------------------------------------------------------ JSON
  private onJson(conn: Conn, m: ClientMsg) {
    if (m.t === 'hello') return this.hello(conn, m);
    if (m.t === 'ping') return this.send(conn, { t: 'pong', t0: Number(m.t0) || 0, now: this.clock.now() });
    const seat = this.bySocket.get(conn);
    if (!seat) return;
    const s = this.state;

    switch (m.t) {
      case 'profile': {
        const name = cleanName(m.name);
        if (name) seat.player.name = name;
        if (PLAYER_COLORS.includes(m.color)) seat.player.color = m.color;
        return this.broadcastState();
      }
      case 'next':
        return this.next();
      case 'back': {
        if (s.scene === 'BOOTH' && s.shoot) return;
        if (s.scene === 'BOOTH' && s.retake) {
          // Back out of a retake: nothing was deleted, so return to where it was started.
          const from = s.retake.from;
          s.retake = null;
          return this.go(from);
        }
        const to = BACK[s.scene];
        if (!to) return;
        return this.go(to);
      }
      case 'layout':
        if (s.scene !== 'LAYOUT' || !LAYOUTS.includes(m.layout)) return;
        s.layout = m.layout;
        s.strip = Array(slotsFor(m.layout)).fill(null);
        return this.broadcastState();
      case 'theme':
        if (s.scene !== 'THEME' || !THEMES.includes(m.theme)) return;
        s.theme = m.theme;
        s.custom = { bg: null, fg: null };
        return this.broadcastState();
      case 'custom':
        if (s.scene !== 'THEME') return;
        if ((m.bg !== null && !isHexColor(m.bg)) || (m.fg !== null && !isHexColor(m.fg))) return;
        s.custom = { bg: m.bg, fg: m.fg };
        return this.broadcastState();
      case 'delay':
        if (s.scene !== 'BOOTH' || s.shoot || !SHOT_DELAYS.includes(m.delay as never)) return;
        s.delay = m.delay;
        return this.broadcastState();
      case 'ready':
        if (s.scene !== 'BOOTH' || s.shoot) return;
        seat.player.ready = !!m.on;
        if (this.seats.length === ROOM_CAPACITY && this.seats.every((x) => x.conn && x.player.ready)) this.startShoot();
        return this.broadcastState();
      case 'slot': {
        if (s.scene !== 'PICK' || !this.plan) return;
        const slot = m.slot, shot = m.shot;
        if (!Number.isInteger(slot) || slot < 0 || slot >= s.strip.length) return;
        if (shot !== null && (!Number.isInteger(shot) || shot < 0 || shot >= this.plan.shots)) return;
        if (shot !== null) s.strip = s.strip.map((v) => (v === shot ? null : v));
        s.strip[slot] = shot;
        return this.broadcastState();
      }
      case 'filter':
        if (s.scene !== 'FILTER' || !(m.filter in FILTERS)) return;
        s.filter = m.filter;
        return this.broadcastState();
      case 'deco':
        if (s.scene !== 'DECORATE') return;
        return this.applyDeco(conn, seat, m.op);
      case 'cursor': {
        if (s.scene === 'LOBBY') return;
        const a = m.a;
        if (typeof a !== 'string' || a.length > CURSOR_KEY_MAX || !CURSOR_KEY_RE.test(a)) return;
        const nums = [m.x, m.y, m.mx, m.my];
        if (a && !nums.every((v) => typeof v === 'number' && Number.isFinite(v))) return;
        const c = m.c === true;
        const [x, y, mx, my] = a ? (nums as number[]).map((v) => Math.min(2, Math.max(-1, v))) : [0, 0, 0, 0];
        const out: ServerMsg = { t: 'cursor', from: seat.player.id, a, x, y, mx, my, ...(c && a ? { c: true } : {}) };
        const now = this.clock.now(), since = now - (seat.cursorAt ?? -Infinity);
        if (a && !c && since < CURSOR_MIN_GAP_MS) {
          // Too soon: hold the newest move and send it when the gap is up, so the resting spot is never lost.
          seat.cursorNext = out;
          seat.cursorTimer ??= this.clock.setTimeout(() => {
            seat.cursorTimer = undefined;
            const next = seat.cursorNext;
            seat.cursorNext = null;
            if (next) {
              seat.cursorAt = this.clock.now();
              this.toPartner(seat, next);
            }
          }, CURSOR_MIN_GAP_MS - since);
          return;
        }
        seat.cursorNext = null; // anything held is older than this
        seat.cursorAt = now;
        return this.toPartner(seat, out);
      }
      case 'retake': {
        // Nothing is deleted here: photos, picks and decorations stay until the new shoot starts,
        // so Back in the booth returns to them untouched.
        if (!['PICK', 'FILTER', 'DECORATE', 'DONE'].includes(s.scene) || !this.plan) return;
        let shot: number | null = null;
        if (m.shot !== undefined) {
          if (s.scene !== 'PICK' || !Number.isInteger(m.shot) || m.shot < 0 || m.shot >= this.setShots) return;
          shot = m.shot;
        }
        s.retake = { from: s.scene, shot };
        return this.go('BOOTH');
      }
    }
  }

  private hello(conn: Conn, m: Extract<ClientMsg, { t: 'hello' }>) {
    const session = typeof m.session === 'string' ? m.session.slice(0, 64) : '';
    if (!session) return this.fail(conn, 'bad', 'Missing session.');
    let seat = this.seats.find((x) => x.session === session);
    if (!seat && this.seats.length < ROOM_CAPACITY) {
      const taken = this.seats.map((x) => x.player.color);
      const color = PLAYER_COLORS.includes(m.color as PlayerColor) && !taken.includes(m.color as PlayerColor)
        ? (m.color as PlayerColor)
        : PLAYER_COLORS.find((c) => !taken.includes(c))!;
      seat = {
        session,
        conn: null,
        player: { id: this.id(), name: cleanName(m.name), color, connected: false, ready: false, tz: 'UTC' },
      };
      this.seats.push(seat);
      this.state.players.push(seat.player);
    }
    // A full room still lets someone take over a seat whose owner is gone (closed tab, new phone).
    // Prefer the seat that was theirs: a reopened tab has a new session but the same saved name
    // and colour. Otherwise a returning person could land in their partner's seat.
    if (!seat) {
      const free = this.seats.filter((x) => !x.conn);
      const name = cleanName(m.name).toLowerCase();
      seat = (name && free.find((x) => x.player.name.toLowerCase() === name))
        || free.find((x) => x.player.color === m.color)
        || free[0];
      if (seat) seat.session = session;
    }
    if (!seat) {
      this.fail(conn, 'full', 'This booth already has two people in it.');
      conn.close(4001, 'full');
      return;
    }
    if (seat.conn && seat.conn !== conn) {
      const old = seat.conn;
      this.bySocket.delete(old);
      old.close(4002, 'replaced');
    }
    seat.conn = conn;
    this.bySocket.set(conn, seat);
    seat.player.connected = true;
    if (typeof m.tz === 'string' && m.tz.length < 64) seat.player.tz = m.tz;
    if (!seat.player.name && m.name) seat.player.name = cleanName(m.name);

    this.send(conn, { t: 'welcome', you: seat.player.id, now: this.clock.now() });
    this.send(conn, { t: 'deco', items: this.deco });
    if (this.state.scene === 'LOBBY' && this.seats.length === ROOM_CAPACITY) this.state.scene = 'NAMES';
    this.broadcastState();
    // After the state, so the client already knows which run these photos belong to.
    for (const p of this.photos.values()) for (const c of p.chunks) if (c) conn.send(toBuffer(c));
  }

  private next() {
    const s = this.state;
    switch (s.scene) {
      case 'NAMES':
        if (this.seats.length === ROOM_CAPACITY && s.players.every((p) => p.name)) this.go('LAYOUT');
        return;
      case 'LAYOUT':
        return this.go('THEME');
      case 'THEME':
        return this.go('BOOTH');
      case 'PICK':
        if (s.strip.some((v) => v !== null)) this.go('FILTER');
        return;
      case 'FILTER':
        return this.go('DECORATE');
      case 'DECORATE':
        return this.go('DONE');
    }
  }

  private go(scene: Scene) {
    this.state.scene = scene;
    for (const p of this.state.players) p.ready = false;
    this.broadcastState();
  }

  // ------------------------------------------------------------ the shoot
  private startShoot() {
    const s = this.state;
    const t0 = this.clock.now() + SHOT_LEAD_MS;
    const only = s.retake?.shot ?? null;
    if (only !== null && this.plan && only < this.setShots) {
      // Redo one shot: same photo set, same picks; the new photo replaces the old one when it lands.
      const plan: ShotPlan = {
        run: s.run, t0, delay: s.delay, gap: SHOT_GAP_MS, shots: 1, prompts: pickPrompts(1, this.rand),
        take: ++this.take, only,
      };
      this.plan = plan;
      s.shoot = plan;
      s.got = this.seats.map((_, i) => s.got[i] ?? Array(this.setShots).fill(true));
      for (const row of s.got) row[only] = false;
      this.schedule(fireAt(plan, 0) - this.clock.now() + 3000, () => this.chaseMissing());
      return;
    }
    // A whole new set: the old photos and decorations go now (not when Retake was pressed).
    const shots = shotsFor(s.layout);
    this.resetShots();
    if (this.deco.length) {
      this.deco = [];
      this.broadcast({ t: 'deco', items: [] });
    }
    s.retake = null;
    const plan: ShotPlan = {
      run: ++s.run, t0, delay: s.delay, gap: SHOT_GAP_MS, shots, prompts: pickPrompts(shots, this.rand), take: ++this.take,
    };
    this.plan = plan;
    this.setShots = shots;
    s.shoot = plan;
    s.got = this.seats.map(() => Array(shots).fill(false));
    s.shotAt = fireAt(plan, 0);
    this.schedule(fireAt(plan, shots - 1) - this.clock.now() + 3000, () => this.chaseMissing());
  }

  /** The shots the current plan is filling. */
  private planShots() {
    const p = this.plan!;
    return [...Array(p.shots).keys()].map((i) => shotIndex(p, i));
  }

  /** After the last shot: ask for anything missing, then move on regardless after a grace period. */
  private chaseMissing() {
    if (this.allPhotosIn()) return this.finishShoot();
    this.seats.forEach((seat, i) => {
      if (!seat.conn) return;
      for (const shot of this.planShots()) {
        if (!this.state.got[i]?.[shot]) this.send(seat.conn!, { t: 'need', shot });
      }
    });
    this.schedule(SHOT_GRACE_MS, () => this.finishShoot());
  }

  private allPhotosIn() {
    const want = this.planShots();
    return this.state.got.length === ROOM_CAPACITY && this.state.got.every((row) => want.every((k) => row[k]));
  }

  private finishShoot() {
    this.cancelTimer();
    const s = this.state;
    if (s.scene !== 'BOOTH' || !s.shoot) return;
    const single = s.shoot.only !== undefined;
    s.shoot = null;
    if (single) {
      // The strip already points at the redone shot, so the new photo shows up in place.
      const from = s.retake?.from ?? 'PICK';
      s.retake = null;
      this.refreshGot();
      return this.go(from);
    }
    s.retake = null;
    const usable = [...Array(this.plan!.shots).keys()].filter((i) => s.got.some((row) => row[i]));
    s.strip = Array.from({ length: slotsFor(s.layout) }, (_, k) => usable[k] ?? null);
    this.go('PICK');
  }

  private abortShoot() {
    this.cancelTimer();
    if (this.state.shoot?.only !== undefined) {
      // A single-shot redo was interrupted: keep every photo; whatever arrived already replaced the old one.
      this.state.shoot = null;
      this.refreshGot();
    } else {
      this.resetShots();
    }
    for (const p of this.state.players) p.ready = false;
  }

  /** `got` from the photos actually held (after a single-shot redo ends early or late). */
  private refreshGot() {
    const s = this.state;
    s.got = this.seats.map((_, i) => [...Array(this.setShots).keys()].map((k) => !!this.photos.get(`${i}:${k}`)?.done));
  }

  private resetShots() {
    this.cancelTimer();
    const s = this.state;
    s.shoot = null;
    s.got = [];
    s.strip = Array(slotsFor(s.layout)).fill(null);
    this.photos.clear();
    this.photoBytes = 0;
  }

  private schedule(ms: number, fn: () => void) {
    this.cancelTimer();
    this.timer = this.clock.setTimeout(() => {
      this.timer = null;
      fn();
    }, Math.max(0, ms));
  }
  private cancelTimer() {
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = null;
  }

  // ------------------------------------------------------------ binary
  private onBinary(conn: Conn, u8: Uint8Array) {
    const seat = this.bySocket.get(conn);
    if (!seat || u8.length < 1) return;
    const me = this.seats.indexOf(seat);
    const s = this.state;

    if (u8[0] === BIN.PREVIEW) {
      if (s.scene !== 'BOOTH' || u8.length <= PREVIEW_HEADER) return;
      const out = u8.slice();
      out[2] = me;
      const partner = this.partnerOf(seat);
      partner?.conn?.send(toBuffer(out));
      return;
    }

    if (u8[0] === BIN.PREVIEW_ACK) {
      if (s.scene !== 'BOOTH' || u8.length !== 2) return;
      this.partnerOf(seat)?.conn?.send(toBuffer(u8.slice()));
      return;
    }

    if (u8[0] === BIN.PHOTO) {
      if (u8.length <= PHOTO_HEADER || u8.length > PHOTO.chunk + PHOTO_HEADER + 1024) return;
      const plan = this.plan;
      const shooting = s.scene === 'BOOTH' && !!s.shoot;
      const late = ['PICK', 'FILTER', 'DECORATE', 'DONE'].includes(s.scene) && s.got.length > 0;
      if (!plan || plan.run !== s.run || !(shooting || late)) return;
      const shot = u8[2], ci = u8[3], cn = u8[4];
      if (shot >= this.setShots || cn === 0 || cn > 64 || ci >= cn) return;
      if (plan.only !== undefined && shot !== plan.only) return;
      const key = `${me}:${shot}`;
      let p = this.photos.get(key);
      if (p && p.take !== plan.take) {
        // The first chunk of a redone shot replaces the old photo.
        this.photoBytes -= p.chunks.reduce((n, c) => n + (c?.length ?? 0), 0);
        this.photos.delete(key);
        p = undefined;
      }
      if (p?.done) return; // already complete; a resend after a "need" raced the original
      if (!p || p.chunks.length !== cn) {
        if (p) this.photoBytes -= p.chunks.reduce((n, c) => n + (c?.length ?? 0), 0);
        p = { chunks: Array(cn).fill(null), have: 0, done: false, take: plan.take };
        this.photos.set(key, p);
      }
      if (p.chunks[ci]) return;
      if (this.photoBytes + u8.length > MAX_PHOTO_BYTES) return;
      const out = u8.slice();
      out[5] = me;
      p.chunks[ci] = out;
      p.have++;
      this.photoBytes += out.length;
      this.partnerOf(seat)?.conn?.send(toBuffer(out));
      if (p.have === cn) {
        p.done = true;
        if (s.got[me]) s.got[me][shot] = true;
        if (shooting && this.allPhotosIn()) this.finishShoot();
        else this.broadcastState();
      }
    }
  }

  // ------------------------------------------------------------ decorations
  private applyDeco(conn: Conn, seat: Seat, op: DecoOp) {
    if (!op || typeof op !== 'object') return;
    let clean: DecoOp | null = null;
    if (op.op === 'add') {
      const item = cleanDecoItem(op.item);
      if (!item || this.deco.some((d) => d.id === item.id)) return;
      if (decoFull(this.deco, item)) {
        this.fail(conn, 'limit', 'That’s the most decorations of that kind a strip can hold.');
        return this.send(conn, { t: 'deco', items: this.deco });
      }
      this.deco = [...this.deco, item];
      clean = { op: 'add', item };
    } else if (op.op === 'update') {
      const patch = cleanDecoPatch(op.patch);
      if (!patch || typeof op.id !== 'string') return;
      this.deco = applyDecoPatch(this.deco, op.id, patch);
      clean = { op: 'update', id: op.id, patch };
    } else if (op.op === 'remove') {
      if (typeof op.id !== 'string') return;
      this.deco = this.deco.filter((d) => d.id !== op.id);
      clean = { op: 'remove', id: op.id };
    } else if (op.op === 'clear') {
      this.deco = [];
      clean = { op: 'clear' };
    }
    if (clean) this.toPartner(seat, { t: 'decoOp', op: clean });
  }

  /** For tests and debugging. */
  get decorations() {
    return this.deco;
  }

  // ------------------------------------------------------------ sending
  private partnerOf(seat: Seat) {
    return this.seats.find((x) => x !== seat) ?? null;
  }
  private toPartner(seat: Seat, msg: ServerMsg) {
    const p = this.partnerOf(seat);
    if (p?.conn) this.send(p.conn, msg);
  }
  private send(conn: Conn, msg: ServerMsg) {
    conn.send(JSON.stringify(msg));
  }
  private broadcast(msg: ServerMsg) {
    const text = JSON.stringify(msg);
    for (const seat of this.seats) seat.conn?.send(text);
  }
  private broadcastState() {
    this.broadcast({ t: 'state', state: this.state });
  }
  private fail(conn: Conn, code: ErrorCode, message: string) {
    this.send(conn, { t: 'error', code, message });
  }
  private id() {
    let s = '';
    for (let i = 0; i < 10; i++) s += 'abcdefghijkmnopqrstuvwxyz23456789'[Math.floor(this.rand() * 33)];
    return s;
  }
}

function toBuffer(u8: Uint8Array): ArrayBuffer {
  return u8.byteOffset === 0 && u8.byteLength === u8.buffer.byteLength
    ? (u8.buffer as ArrayBuffer)
    : (u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) as ArrayBuffer);
}
