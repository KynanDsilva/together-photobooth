import {
  BIN, FLAG_MASK, PHOTO, PHOTO_HEADER, PREVIEW, PREVIEW_HEADER, fireAt, shotIndex, type ShotPlan,
} from '@together/shared';
import { cameraErrorText, hasSecondCamera, openCamera, type Camera, type Facing } from './media/camera';
import { ctx2d, encodeJpeg, layerFromPixels, makeCanvas, pack, type PersonLayer } from './media/frames';
import { LiveDecoder } from './media/liveDecoder';
import { refineMask, steadyMask } from './media/refine';
import {
  PHOTO_MODEL_URL, loadPhotoSegmenter, loadSegmenters, multiclassPersonMask, resultToMask,
  type Delegate, type PhotoSegmenter, type Segmenters,
} from './media/segment';
import { shutter } from './media/sound';
import { net } from './net/net';
import { photos } from './photos';
import { myIndexOf, useStore } from './store';

export type BoothStatus = {
  camera: 'off' | 'starting' | 'on' | 'error';
  cameraError: string | null;
  seg: 'off' | 'loading' | 'ready' | 'failed';
  slow: boolean; // segmentation too slow on this device → plain window instead of cut-out
  cutoutPref: boolean;
  canFlip: boolean;
  /** Live-picture health, refreshed once a second (null until frames flow). */
  live: LiveStats | null;
};
export type LiveStats = {
  delay: number | null; // ms from my partner's camera until their frame reaches me (median, last second)
  shown: number | null; // ms from my partner's camera until their frame is on my screen (decoded)
  fps: number; // partner frames received per second
  sendFps: number; // frames I sent per second
  rtt: number | null; // my frames' quickest there-and-back time recently, ms
  work: number | null; // my device's main-thread time per live frame (grab + cut-out + pack), ms
  lite: number; // 0 = full live quality; 1 = cut-out every other frame; 2 = also a smaller picture
};

/** `?debug=1` once shows the live-delay readout in the booth (remembered; `?debug=0` hides it). */
export const showLiveDebug = (() => {
  const q = new URLSearchParams(location.search).get('debug');
  if (q === '1') localStorage.setItem('together.debug', '1');
  if (q === '0') localStorage.removeItem('together.debug');
  return localStorage.getItem('together.debug') === '1';
})();

/** Frames may be "in flight" this much longer than the quickest recent round trip before I pause. */
const QUEUE_SLACK_MS = 90;
const MAX_IN_FLIGHT = 8;
/**
 * A live frame should leave room in its ~83 ms slot (12 fps) for decoding my partner's picture,
 * drawing, and the network. Above this much work per frame, step down a level (see `lite`).
 */
const WORK_BUDGET_MS = 40;
/** Live picture size at the lightest level (full size is PREVIEW.long). */
const LITE_LONG = 240;

const PREF_KEY = 'together.cutout';

/** One throwaway run, so shader compilation and buffer setup don't happen during a shoot. */
function warmUp(seg: { segment(img: HTMLCanvasElement): { close(): void } }) {
  try {
    const c = makeCanvas(640, 480);
    const x = ctx2d(c);
    x.fillStyle = '#c99';
    x.fillRect(0, 0, 640, 480);
    seg.segment(c).close();
  } catch {
    // a failed warm-up only means the first real photo is slower
  }
}

/**
 * Everything camera-side for the booth: the live loop (grab → segment → my layer + preview to my
 * partner), decoding my partner's preview, and firing the synchronised full-resolution shots.
 */
class Booth {
  status: BoothStatus = {
    camera: 'off', cameraError: null, seg: 'off', slow: false,
    cutoutPref: localStorage.getItem(PREF_KEY) !== '0', canFlip: false, live: null,
  };
  self: PersonLayer | null = null;
  partner: PersonLayer | null = null;
  partnerAt = 0;

  private cam: Camera | null = null;
  private facing: Facing = 'user';
  private seg: Segmenters | null = null;
  private photoSeg: PhotoSegmenter | null = null; // the detailed model, once loaded (photos only)
  private photoSegTried = false;
  private grab = makeCanvas(1, 1);
  private selfCanvas: HTMLCanvasElement | null = null;
  private loopTimer: ReturnType<typeof setTimeout> | null = null;
  private encoding = false;
  private encodingAt = 0;
  private decoding = false;
  private pending: Uint8Array | null = null;
  private segTimes: number[] = [];
  private segFrames = 0;
  private triedCpu = false;
  // While a model is being set up the GPU (or the page) is busy, so live timings say nothing about
  // this device: speed checks wait until this time (performance.now()).
  private measurePausedUntil = 0;
  // A GPU-vs-CPU comparison in progress: the GPU segmenter waits here while CPU is being timed.
  private gpuTrial: { seg: Segmenters; median: number } | null = null;
  // live cut-out polish: blend masks across frames, and re-fit edges unless this device is too slow
  private steady: Uint8ClampedArray | null = null;
  private refineLive = true;
  private refineTimes: number[] = [];
  // a slow device does less live work: 1 = cut out every other frame (reusing the last outline),
  // 2 = also a smaller live picture. Photos are never affected.
  private lite = 0;
  private lastMask: Uint8ClampedArray | null = null;
  private tickNo = 0;
  private workTimes: number[] = [];
  private workAll: number[] = []; // this second, for the readout
  private decoder = new LiveDecoder();
  private shownAges: number[] = [];
  private shotTimers: ReturnType<typeof setTimeout>[] = [];
  private scheduledTake = -1;
  private listeners = new Set<() => void>();
  // live-picture flow control and stats
  private frameId = 0;
  private inFlight = new Map<number, number>(); // frame id → performance.now() when sent
  private rtts: number[] = []; // recent round trips (send → partner's ack back), ms
  private ages: number[] = []; // partner frames' camera-to-me delay this second, ms
  private sent = 0;
  private statsAt = 0;
  private starting: Promise<void> | null = null;

  // ------------------------------------------------------------ lifecycle
  start() {
    this.starting ??= this.doStart().finally(() => (this.starting = null));
    return this.starting;
  }

  private async doStart() {
    if (this.cam) return;
    this.set({ camera: 'starting', cameraError: null });
    try {
      this.cam = await openCamera(this.facing);
      this.set({ camera: 'on', canFlip: await hasSecondCamera() });
    } catch (e) {
      this.set({ camera: 'error', cameraError: cameraErrorText(e) });
      return;
    }
    if (this.status.cutoutPref) void this.loadSeg().then(() => this.loadPhotoSeg());
    this.loop();
  }

  stop() {
    if (this.loopTimer) clearTimeout(this.loopTimer);
    this.loopTimer = null;
    this.cancelShots();
    this.cam?.stop();
    this.cam = null;
    this.self = null;
    this.partner = null;
    this.inFlight.clear();
    this.rtts = [];
    this.ages = [];
    this.set({ camera: 'off', live: null });
  }

  async flip() {
    if (!this.cam) return;
    this.facing = this.facing === 'user' ? 'environment' : 'user';
    this.cam.stop();
    this.cam = null;
    try {
      this.cam = await openCamera(this.facing);
    } catch (e) {
      this.set({ camera: 'error', cameraError: cameraErrorText(e) });
    }
  }

  setCutout(on: boolean) {
    localStorage.setItem(PREF_KEY, on ? '1' : '0');
    this.segTimes = [];
    this.segFrames = 0;
    this.set({ cutoutPref: on, slow: false });
    if (on && (this.status.seg === 'off' || this.status.seg === 'failed')) void this.loadSeg();
  }

  /** Cut out the live preview? */
  get cutoutActive() {
    return this.status.cutoutPref && !this.status.slow && this.status.seg === 'ready' && !!this.seg;
  }
  /** Cut out the real photos? One full-res cut-out per shot is affordable even where the live one isn't. */
  get cutoutForShots() {
    return this.status.cutoutPref && this.status.seg === 'ready' && !!this.seg;
  }

  /**
   * Starts fetching the detailed photo model early (while you pick a layout and theme), so the
   * 16 MB download doesn't compete with the live picture later. Only warms the browser cache.
   */
  prefetchPhotoModel() {
    if (this.photoSegTried || !this.status.cutoutPref) return;
    this.photoSegTried = true;
    void fetch(PHOTO_MODEL_URL, { priority: 'low' } as RequestInit).catch(() => undefined);
  }

  /**
   * Loads the detailed model for photos once the live one is running; photos use the live one
   * until then. Setting a model up and its first run block the page for a moment (seconds on a weak
   * device), which would delay shot timers, so this never happens while a shoot is on.
   */
  private async loadPhotoSeg() {
    if (this.photoSeg || !this.seg) return;
    this.measurePausedUntil = Infinity;
    try {
      await this.whenNotShooting();
      const ps = await loadPhotoSegmenter();
      await this.whenNotShooting();
      const t = performance.now();
      warmUp(ps.seg);
      this.photoSeg = ps;
      if (import.meta.env.DEV) console.debug(`detailed photo model on ${ps.delegate}, warmed up in ${(performance.now() - t).toFixed(0)} ms`);
    } catch (e) {
      console.warn('detailed photo model unavailable; photos use the live model', e);
    } finally {
      this.pauseMeasuring(3000);
    }
  }

  /** Ignore live timings for a while (a model just loaded; the first frames after are not typical). */
  private pauseMeasuring(ms: number) {
    this.measurePausedUntil = performance.now() + ms;
    this.segTimes = [];
    this.workTimes = [];
  }
  private get measuring() {
    return performance.now() >= this.measurePausedUntil;
  }

  private async whenNotShooting() {
    while (this.cam && (useStore.getState().room?.shoot || this.shotTimers.length))
      await new Promise((r) => setTimeout(r, 500));
  }

  private async loadSeg(only?: Delegate) {
    this.set({ seg: 'loading' });
    try {
      this.seg = await loadSegmenters(only);
      warmUp(this.seg.image); // photo mode's first run is slow: get it out of the way before any shoot
      if (this.measurePausedUntil !== Infinity) this.pauseMeasuring(3000);
      this.set({ seg: 'ready' });
      if (import.meta.env.DEV) console.debug(`segmentation on ${this.seg.delegate}`);
    } catch (e) {
      console.warn('segmentation unavailable', e);
      this.set({ seg: 'failed' });
    }
  }

  // ------------------------------------------------------------ live loop
  private loop = () => {
    const t0 = performance.now();
    if (t0 - this.statsAt >= 1000) this.publishStats(t0);
    try {
      this.tick();
    } catch (e) {
      console.warn('booth tick', e);
    }
    const spent = performance.now() - t0;
    this.loopTimer = setTimeout(this.loop, Math.max(4, 1000 / PREVIEW.fps - spent));
  };

  private tick() {
    const v = this.cam?.video;
    if (!v || v.readyState < 2 || !v.videoWidth) return;
    const started = performance.now();
    const long = this.lite >= 2 ? LITE_LONG : PREVIEW.long;
    const k = long / Math.max(v.videoWidth, v.videoHeight);
    const w = Math.round(v.videoWidth * k), h = Math.round(v.videoHeight * k);
    if (this.grab.width !== w || this.grab.height !== h) {
      this.grab.width = w;
      this.grab.height = h;
    }
    const gc = ctx2d(this.grab, true);
    gc.drawImage(v, 0, 0, w, h);
    const capturedAt = net.serverNow();
    const img = gc.getImageData(0, 0, w, h);

    let mask: Uint8ClampedArray | null = null;
    const reuse = this.lite >= 1 && (this.tickNo++ & 1) === 1 && this.lastMask?.length === w * h;
    if (this.cutoutActive && reuse) {
      mask = this.lastMask; // people move little in 1/12 s; the outline from the last frame still fits
    } else if (this.cutoutActive) {
      const t = performance.now();
      const r = this.seg!.video.segmentForVideo(this.grab, t);
      mask = resultToMask(r);
      r.close();
      this.noteSegTime(performance.now() - t);
      if (mask && mask.length !== w * h) mask = null;
      if (mask) {
        this.steady = steadyMask(mask, this.steady);
        mask = this.steady;
        if (this.refineLive) {
          const t2 = performance.now();
          mask = refineMask(img.data, mask, w, h);
          this.noteRefineTime(performance.now() - t2);
        }
      }
    }
    if (!mask) this.steady = null;
    this.lastMask = mask;
    this.sendPreview(w, h, mask, capturedAt);
    this.self = layerFromPixels(img, mask, this.selfCanvas, 2);
    this.selfCanvas = this.self.canvas;
    this.noteWork(performance.now() - started);
  }

  /** Too much main-thread work per live frame on this device? Do less (one step at a time). */
  private noteWork(ms: number) {
    this.workAll.push(ms);
    if (!this.cutoutActive || this.lite >= 2 || !this.measuring) return;
    this.workTimes.push(ms);
    if (this.workTimes.length < 24) return;
    const sorted = [...this.workTimes].sort((a, b) => a - b);
    this.workTimes = [];
    const median = sorted[sorted.length >> 1];
    if (median <= WORK_BUDGET_MS) return;
    this.lite++;
    if (import.meta.env.DEV) console.debug(`live work ${median.toFixed(0)} ms/frame: lighter live mode ${this.lite}`);
  }

  /**
   * Too slow for a live preview? A weak or emulated GPU can be far slower than MediaPipe's CPU
   * (wasm) path, so time CPU too and keep the faster; only if both are slow fall back to an uncut
   * live window. Timings taken while a model is being set up are ignored (the GPU is busy then),
   * and switching never turns the cut-out off in between: the current one keeps running.
   */
  private noteSegTime(ms: number) {
    if (++this.segFrames <= 5 || !this.measuring) return; // warm-up frames compile shaders and allocate
    this.segTimes.push(ms);
    if (this.segTimes.length < 24) return;
    const median = [...this.segTimes].sort((a, b) => a - b)[this.segTimes.length >> 1];
    this.segTimes = [];

    const trial = this.gpuTrial;
    if (trial) {
      // CPU has been timed: keep whichever is faster.
      this.gpuTrial = null;
      let best = median;
      if (trial.median <= median) {
        this.seg = trial.seg;
        best = trial.median;
      }
      // The live workload just changed; judge the lighter modes afresh at the new speed.
      this.lite = 0;
      this.pauseMeasuring(1000);
      if (import.meta.env.DEV) console.debug(`segmentation: GPU ${trial.median.toFixed(0)} ms, CPU ${median.toFixed(0)} ms; using ${this.seg?.delegate}`);
      if (best > 90) this.set({ slow: true });
      return;
    }
    if (median <= 90) return;
    if (this.seg?.delegate === 'GPU' && !this.triedCpu) {
      this.triedCpu = true;
      const gpu = this.seg;
      if (import.meta.env.DEV) console.debug(`GPU segmentation ${median.toFixed(0)} ms/frame; timing CPU too`);
      loadSegmenters('CPU')
        .then((cpu) => {
          if (this.seg !== gpu) return; // turned off/on meanwhile
          warmUp(cpu.image);
          this.gpuTrial = { seg: gpu, median };
          this.seg = cpu;
          this.steady = null;
          this.segFrames = 0;
          this.pauseMeasuring(1000);
        })
        .catch(() => this.set({ slow: true }));
    } else this.set({ slow: true });
  }

  /**
   * Send a frame only if the way to my partner is clear. Every frame is confirmed by my partner's
   * phone; if the oldest unconfirmed one has been out noticeably longer than a normal round trip,
   * frames are queuing somewhere (my upload, the server, their download) and anything I add now
   * would arrive late. So I skip frames until the queue drains: fewer frames, but never old ones.
   */
  private pathClear(now: number) {
    for (const [id, t] of this.inFlight) if (now - t > 3000) this.inFlight.delete(id); // lost (e.g. partner reloaded)
    if (this.inFlight.size === 0) return true;
    if (this.inFlight.size >= MAX_IN_FLIGHT) return false;
    const base = this.rtts.length ? Math.min(...this.rtts) : 400;
    let oldest = Infinity;
    for (const t of this.inFlight.values()) oldest = Math.min(oldest, t);
    return now - oldest < base + QUEUE_SLACK_MS;
  }

  /** Live edge re-fitting is a nicety: drop it (photos keep it) if it eats into the frame budget. */
  private noteRefineTime(ms: number) {
    this.refineTimes.push(ms);
    if (this.refineTimes.length < 24) return;
    const avg = this.refineTimes.reduce((a, b) => a + b, 0) / this.refineTimes.length;
    this.refineTimes = [];
    if (avg > 18) {
      this.refineLive = false;
      if (import.meta.env.DEV) console.debug(`live edge refinement off (${avg.toFixed(0)} ms/frame)`);
    }
  }

  private sendPreview(w: number, h: number, mask: Uint8ClampedArray | null, capturedAt: number) {
    // Watchdog: an encode that never calls back (a busy or reset GPU process) must not stop the live picture for good.
    if (this.encoding && performance.now() - this.encodingAt > 1000) this.encoding = false;
    if (this.encoding || net.status !== 'open' || net.buffered > 64 * 1024) return;
    const s = useStore.getState();
    const me = myIndexOf(s);
    if (!s.room?.players.some((p, i) => i !== me && p.connected)) return; // nobody to send to
    if (!this.pathClear(performance.now())) return;
    this.encoding = true;
    const at = (this.encodingAt = performance.now());
    const packed = pack(this.grab, w, h, mask);
    encodeJpeg(packed, PREVIEW.quality)
      .then(async (blob) => {
        const body = new Uint8Array(await blob.arrayBuffer());
        const out = new Uint8Array(PREVIEW_HEADER + body.length);
        const id = (this.frameId = (this.frameId + 1) & 0xff);
        out.set([BIN.PREVIEW, mask ? FLAG_MASK : 0, 0xff, id]);
        new DataView(out.buffer).setUint32(4, capturedAt >>> 0, true);
        out.set(body, PREVIEW_HEADER);
        this.inFlight.set(id, performance.now());
        this.sent++;
        net.sendBin(out);
      })
      .catch(() => undefined)
      .finally(() => {
        if (this.encodingAt === at) this.encoding = false; // not if the watchdog already moved on
      });
  }

  /** My partner confirmed one of my frames. Acks arrive in order, so any older unconfirmed ones are gone. */
  onAck(u8: Uint8Array) {
    const at = this.inFlight.get(u8[1]);
    if (at === undefined) return;
    const now = performance.now();
    for (const [id, t] of this.inFlight) if (t <= at) this.inFlight.delete(id);
    this.rtts.push(now - at);
    if (this.rtts.length > 60) this.rtts.shift(); // ~5 s: adapts if the route changes
  }

  private publishStats(now: number) {
    const secs = this.statsAt ? (now - this.statsAt) / 1000 : 1;
    this.statsAt = now;
    const med = (a: number[]) => (a.length ? Math.round([...a].sort((x, y) => x - y)[a.length >> 1]) : null);
    const live: LiveStats = {
      delay: med(this.ages),
      shown: med(this.shownAges),
      fps: Math.round(this.ages.length / secs),
      sendFps: Math.round(this.sent / secs),
      rtt: this.rtts.length ? Math.round(Math.min(...this.rtts)) : null,
      work: med(this.workAll),
      lite: this.lite,
    };
    this.ages = [];
    this.shownAges = [];
    this.workAll = [];
    this.sent = 0;
    const was = this.status.live;
    if (!was || (Object.keys(live) as (keyof LiveStats)[]).some((k) => was[k] !== live[k])) this.set({ live });
  }

  /** My partner's live frame arrived: confirm it at once (flow control), note its age, show the newest. */
  onPreview(u8: Uint8Array) {
    if (u8.length <= PREVIEW_HEADER) return;
    net.sendBin(new Uint8Array([BIN.PREVIEW_ACK, u8[3]]));
    this.ages.push(ageOf(u8));
    this.decodeLatest(u8);
  }

  /** Decodes one frame at a time and always skips to the newest. */
  private decodeLatest(u8: Uint8Array) {
    if (this.decoding) {
      this.pending = u8;
      return;
    }
    this.decoding = true;
    this.decoder
      .decode(u8.subarray(PREVIEW_HEADER), u8[1], 2)
      .then((l) => {
        this.partner = l;
        this.partnerAt = performance.now();
        this.shownAges.push(ageOf(u8)); // drawn on the next animation frame
      })
      .catch(() => undefined)
      .finally(() => {
        this.decoding = false;
        const next = this.pending;
        this.pending = null;
        if (next) this.decodeLatest(next);
      });
  }

  // ------------------------------------------------------------ the shoot
  schedule(plan: ShotPlan) {
    if (plan.take === this.scheduledTake) return;
    this.cancelShots();
    this.scheduledTake = plan.take;
    for (let i = 0; i < plan.shots; i++) {
      const ms = fireAt(plan, i) - net.serverNow();
      if (ms < -1500) continue; // long gone (e.g. we reconnected mid-shoot)
      this.shotTimers.push(setTimeout(() => void this.capture(i, plan), Math.max(0, ms)));
    }
  }

  cancelShots() {
    this.shotTimers.forEach(clearTimeout);
    this.shotTimers = [];
    this.scheduledTake = -1;
  }

  /** Capture `i` of the plan (fills shot `shotIndex(plan, i)`: the same, unless redoing one shot). */
  private async capture(i: number, plan: ShotPlan) {
    const shot = shotIndex(plan, i);
    const v = this.cam?.video;
    if (!v || !v.videoWidth) return;
    const k = Math.min(1, PHOTO.long / Math.max(v.videoWidth, v.videoHeight));
    const w = Math.round(v.videoWidth * k), h = Math.round(v.videoHeight * k);
    const frame = makeCanvas(w, h);
    ctx2d(frame).drawImage(v, 0, 0, w, h);
    const skew = net.serverNow() - fireAt(plan, i);
    shutter();
    if (import.meta.env.DEV) console.debug(`shot ${shot}: fired ${skew.toFixed(0)} ms from the plan`);

    let mask: Uint8ClampedArray | null = null;
    if (this.cutoutForShots) {
      try {
        mask = this.segmentPhoto(frame);
        if (mask && mask.length !== w * h) mask = null;
        if (mask) {
          const t = performance.now();
          mask = refineMask(ctx2d(frame, true).getImageData(0, 0, w, h).data, mask, w, h);
          if (import.meta.env.DEV) console.debug(`shot ${shot}: edges refined in ${(performance.now() - t).toFixed(0)} ms`);
        }
      } catch (e) {
        console.warn('segment shot', e);
      }
    }
    const flags = mask ? FLAG_MASK : 0;
    const blob = await encodeJpeg(pack(frame, w, h, mask), PHOTO.quality);
    if (photos.run !== plan.run) return; // a retake started meanwhile
    const me = myIndexOf(useStore.getState());
    if (me < 0) return;
    photos.put(me, shot, blob, flags);
    await this.sendPhoto(shot, blob, flags);
  }

  /** The person mask for a photo: the detailed model if it's ready, else the live model's photo mode. */
  private segmentPhoto(frame: HTMLCanvasElement): Uint8ClampedArray | null {
    if (this.photoSeg) {
      try {
        const r = this.photoSeg.seg.segment(frame);
        const m = multiclassPersonMask(r);
        r.close();
        if (m) return m;
      } catch (e) {
        console.warn('detailed photo model failed; using the live model', e);
        this.photoSeg = null;
      }
    }
    const r = this.seg!.image.segment(frame);
    const m = resultToMask(r);
    r.close();
    return m;
  }

  /** The server asked again (it missed my photo); resend from what I kept. */
  resend(shot: number) {
    const me = myIndexOf(useStore.getState());
    const p = photos.get(me, shot);
    if (p) void this.sendPhoto(shot, p.blob, p.flags);
  }

  private async sendPhoto(shot: number, blob: Blob, flags: number) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const cn = Math.max(1, Math.ceil(bytes.length / PHOTO.chunk));
    for (let ci = 0; ci < cn; ci++) {
      const part = bytes.subarray(ci * PHOTO.chunk, (ci + 1) * PHOTO.chunk);
      const out = new Uint8Array(PHOTO_HEADER + part.length);
      out.set([BIN.PHOTO, flags, shot, ci, cn, 0xff]);
      out.set(part, PHOTO_HEADER);
      net.sendBin(out);
    }
  }

  // ------------------------------------------------------------ status for React
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getStatus = () => this.status;
  private set(p: Partial<BoothStatus>) {
    this.status = { ...this.status, ...p };
    this.listeners.forEach((f) => f());
  }
}

/** How old a live frame is now: its capture stamp (server clock) to my server clock, ms. */
function ageOf(u8: Uint8Array) {
  const stamp = new DataView(u8.buffer, u8.byteOffset).getUint32(4, true);
  const age = ((net.serverNow() >>> 0) - stamp) >>> 0;
  return age > 0x7fffffff ? 0 : age; // a hair below zero = clocks a few ms apart
}

export const booth = new Booth();
