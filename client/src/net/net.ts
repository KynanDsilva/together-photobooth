import type { ClientMsg, ServerMsg } from '@together/shared';

export type NetStatus = 'idle' | 'connecting' | 'open' | 'reconnecting' | 'closed';

type Handlers = {
  message: (m: ServerMsg) => void;
  binary: (u8: Uint8Array) => void;
  status: (s: NetStatus, closeCode?: number) => void;
};

/**
 * One reconnecting WebSocket to the room, plus a clock offset to the server (shots are scheduled
 * in server time so both phones fire together).
 */
class Net {
  status: NetStatus = 'idle';
  /** serverTime ≈ Date.now() + offset */
  offset = 0;
  private ws: WebSocket | null = null;
  private code = '';
  private hello: (() => ClientMsg) | null = null;
  private retry = 0;
  private stopped = false;
  private h: Handlers | null = null;
  private samples: { rtt: number; off: number }[] = [];
  private syncTimers: ReturnType<typeof setTimeout>[] = [];
  private retryTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    document.addEventListener('visibilitychange', () => {
      // Phones drop sockets in the background; come straight back when the tab is visible again.
      if (document.visibilityState === 'visible' && this.status === 'reconnecting') {
        if (this.retryTimer) clearTimeout(this.retryTimer);
        this.open();
      }
    });
  }

  setHandlers(h: Handlers) {
    this.h = h;
  }

  connect(code: string, hello: () => ClientMsg) {
    this.code = code;
    this.hello = hello;
    this.stopped = false;
    this.retry = 0;
    this.open();
  }

  close() {
    this.stopped = true;
    this.ws?.close(1000);
    this.ws = null;
    this.setStatus('idle');
  }

  send(m: ClientMsg) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }
  sendBin(u8: Uint8Array<ArrayBuffer>) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(u8);
  }
  get buffered() {
    return this.ws?.bufferedAmount ?? 0;
  }
  serverNow() {
    return Date.now() + this.offset;
  }

  private open() {
    this.setStatus(this.retry ? 'reconnecting' : 'connecting');
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/api/room/${this.code}/ws`);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    ws.onopen = () => {
      if (ws !== this.ws) return;
      this.retry = 0;
      this.setStatus('open');
      if (this.hello) this.send(this.hello());
      this.startSync();
    };
    ws.onmessage = (e) => {
      if (ws !== this.ws) return;
      if (typeof e.data === 'string') {
        let m: ServerMsg;
        try {
          m = JSON.parse(e.data);
        } catch {
          return;
        }
        if (m.t === 'pong') this.onPong(m.t0, m.now);
        this.h?.message(m);
      } else this.h?.binary(new Uint8Array(e.data as ArrayBuffer));
    };
    ws.onclose = (e) => {
      if (ws !== this.ws) return;
      this.stopSync();
      // 4001 = room full, 4002 = this seat was opened in another tab: retrying would fight it.
      if (this.stopped || e.code === 4001 || e.code === 4002) {
        this.setStatus('closed', e.code);
        return;
      }
      this.retry++;
      this.setStatus('reconnecting');
      this.retryTimer = setTimeout(() => this.open(), Math.min(8000, 400 * 2 ** this.retry));
    };
  }

  private setStatus(s: NetStatus, code?: number) {
    this.status = s;
    this.h?.status(s, code);
  }

  // NTP-style: keep the offset from the sample with the smallest round trip.
  private startSync() {
    this.stopSync();
    this.samples = [];
    for (let i = 0; i < 6; i++) this.syncTimers.push(setTimeout(() => this.ping(), i * 250));
    const again = () => {
      this.ping();
      this.syncTimers.push(setTimeout(again, 10000));
    };
    // Doubles as the heartbeat: the server drops sockets that stay silent for 40 s.
    this.syncTimers.push(setTimeout(again, 10000));
  }
  private stopSync() {
    this.syncTimers.forEach(clearTimeout);
    this.syncTimers = [];
  }
  private ping() {
    this.send({ t: 'ping', t0: Date.now() });
  }
  private onPong(t0: number, serverNow: number) {
    const now = Date.now();
    const rtt = now - t0;
    if (rtt < 0 || rtt > 10000) return;
    this.samples.push({ rtt, off: serverNow + rtt / 2 - now });
    if (this.samples.length > 12) this.samples.shift();
    this.offset = this.samples.reduce((a, b) => (b.rtt < a.rtt ? b : a)).off;
  }
}

export const net = new Net();
