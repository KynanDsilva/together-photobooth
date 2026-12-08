import { PHOTO_HEADER } from '@together/shared';
import { decodeLayer, type PersonLayer } from './media/frames';

type Photo = { blob: Blob; flags: number };
type Partial = { chunks: (Uint8Array | null)[]; have: number };

/**
 * Every full-resolution shot of the current run, mine and my partner's, as packed JPEGs.
 * Decoding into cut-out layers happens lazily and is cached.
 */
class PhotoStore {
  run = -1;
  version = 0;
  private photos = new Map<string, Photo>();
  private takes = new Map<string, number>(); // bumps when a redone shot replaces a photo
  private parts = new Map<string, Partial>();
  private layers = new Map<string, Promise<PersonLayer | null>>();
  private listeners = new Set<() => void>();

  /** A new shoot (or a retake) starts a new run: drop the old photos. */
  syncRun(run: number) {
    if (run === this.run) return;
    this.run = run;
    this.photos.clear();
    this.takes.clear();
    this.parts.clear();
    this.layers.clear();
    this.bump();
  }

  put(player: number, shot: number, blob: Blob, flags: number) {
    const key = `${player}:${shot}`;
    this.photos.set(key, { blob, flags });
    this.takes.set(key, (this.takes.get(key) ?? 0) + 1);
    this.layers.delete(key);
    this.bump();
  }

  get(player: number, shot: number) {
    return this.photos.get(`${player}:${shot}`) ?? null;
  }
  has(player: number, shot: number) {
    return this.photos.has(`${player}:${shot}`);
  }

  /** Reassembles a chunked photo relayed by the server. */
  onChunk(u8: Uint8Array) {
    const flags = u8[1], shot = u8[2], ci = u8[3], cn = u8[4], player = u8[5];
    const key = `${player}:${shot}`;
    let p = this.parts.get(key);
    if (!p || p.chunks.length !== cn) {
      p = { chunks: Array(cn).fill(null), have: 0 };
      this.parts.set(key, p);
    }
    if (p.chunks[ci]) return;
    p.chunks[ci] = u8.slice(PHOTO_HEADER);
    p.have++;
    if (p.have === cn) {
      this.parts.delete(key);
      this.put(player, shot, new Blob(p.chunks as BlobPart[], { type: 'image/jpeg' }), flags);
    }
  }

  layer(player: number, shot: number): Promise<PersonLayer | null> {
    const key = `${player}:${shot}`;
    let l = this.layers.get(key);
    if (!l) {
      const p = this.photos.get(key);
      l = p ? decodeLayer(p.blob, p.flags, 1).catch(() => null) : Promise.resolve(null);
      if (p) this.layers.set(key, l);
    }
    return l;
  }

  /** Identifies a shot's current content for render caches. */
  cellKey(shot: number) {
    const v = (p: number) => this.takes.get(`${p}:${shot}`) ?? 0;
    return `${this.run}:${shot}:${v(0)}.${v(1)}`;
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getVersion = () => this.version;
  private bump() {
    this.version++;
    this.listeners.forEach((f) => f());
  }
}

export const photos = new PhotoStore();
