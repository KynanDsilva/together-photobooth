import { FLAG_MASK } from '@together/shared';
import type { DecodeReply, DecodeRequest } from './decode.worker';
import { ctx2d, decodeLayer, makeCanvas, type PersonLayer } from './frames';

const DECODE_TIMEOUT_MS = 1500;

/**
 * Decodes my partner's live frames in a worker when the browser can (OffscreenCanvas in workers:
 * Chrome, Firefox, Safari 16.4+), otherwise on the main thread as before. Same result either way.
 */
export class LiveDecoder {
  private worker: Worker | null = null;
  private broken = typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined';
  private nextId = 0;
  private timeouts = 0;
  private waiting = new Map<number, (r: DecodeReply) => void>();
  // two canvases, alternating: the one on screen is never redrawn while it is being shown
  private canvases = [makeCanvas(1, 1), makeCanvas(1, 1)];
  private flip = 0;

  async decode(jpeg: Uint8Array, flags: number, step: number): Promise<PersonLayer> {
    const w = this.ensureWorker();
    if (w) {
      const reply = await this.ask(w, jpeg, !!(flags & FLAG_MASK), step);
      if (reply.ok) return this.toLayer(reply);
    }
    return decodeLayer(new Blob([jpeg as BlobPart], { type: 'image/jpeg' }), flags, step);
  }

  dispose() {
    this.worker?.terminate();
    this.worker = null;
    this.failAll();
  }

  private ensureWorker() {
    if (this.broken) return null;
    if (this.worker) return this.worker;
    try {
      const w = new Worker(new URL('./decode.worker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (e: MessageEvent<DecodeReply>) => {
        const done = this.waiting.get(e.data.id);
        this.waiting.delete(e.data.id);
        done?.(e.data);
      };
      w.onerror = () => {
        // a worker that can't start (old browser, module workers unsupported): main thread from now on
        this.broken = true;
        w.terminate();
        this.worker = null;
        this.failAll();
      };
      this.worker = w;
      return w;
    } catch {
      this.broken = true;
      return null;
    }
  }

  private ask(w: Worker, jpeg: Uint8Array, cut: boolean, step: number) {
    return new Promise<DecodeReply>((resolve) => {
      const id = ++this.nextId;
      // Watchdog: a worker that stops answering would freeze my partner's picture. Restart it;
      // after a few strikes, decode on the main thread for the rest of the session.
      const timer = setTimeout(() => {
        if (!this.waiting.has(id)) return;
        if (++this.timeouts >= 3) this.broken = true;
        this.worker?.terminate();
        this.worker = null;
        this.failAll();
      }, DECODE_TIMEOUT_MS);
      this.waiting.set(id, (r) => {
        clearTimeout(timer);
        resolve(r);
      });
      const buf = jpeg.slice().buffer; // a copy we can hand over without copying again
      const msg: DecodeRequest = { id, jpeg: buf, cut, step };
      w.postMessage(msg, [buf]);
    });
  }

  private failAll() {
    for (const [id, done] of this.waiting) done({ id, ok: false });
    this.waiting.clear();
  }

  private toLayer(r: Extract<DecodeReply, { ok: true }>): PersonLayer {
    const c = this.canvases[(this.flip ^= 1)];
    if (c.width !== r.w || c.height !== r.h) {
      c.width = r.w;
      c.height = r.h;
    } else {
      ctx2d(c).clearRect(0, 0, r.w, r.h);
    }
    ctx2d(c).drawImage(r.bitmap, 0, 0);
    r.bitmap.close();
    return { canvas: c, w: r.w, h: r.h, cut: r.cut, m: r.m };
  }
}
