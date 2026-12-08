import { CURSOR_KEY_MAX, type ServerMsg } from '@together/shared';
import { net } from './net/net';
import { useStore } from './store';

/*
 * Live partner cursors, anchored to the page rather than the window.
 *
 * Both people see the same React tree for the same scene (the server owns the scene); only the CSS
 * layout differs between a phone and a laptop. So a pointer is described as "x/y fractions of
 * element K", and the partner finds K in their own page:
 *   - `n.<name>`  an element marked data-cur="<name>" (strip, stage, shot:3, filter:mono, …)
 *   - otherwise a structural path from the .app root to the nearest interactive element or page
 *     section, e.g. `main0>div0>div1>button2` (tag + index among element children).
 * mx/my (fractions of <main>) travel along as a fallback when K can't be found over there.
 */

const SEND_EVERY_MS = 40;
const INTERACTIVE = 'button, a, input, select, textarea, label, .pill, .chip, .opt, .card';
const SECTIONS = '.bottom .inner, header, main';

const appRoot = () => document.querySelector<HTMLElement>('.app');
const mainEl = () => document.querySelector<HTMLElement>('main');

/** The anchor element and key for whatever is under the pointer. */
export function anchorFor(target: Element | null): { el: Element; key: string } | null {
  const root = appRoot();
  if (!root || !target || !root.contains(target)) return null;
  const named = target.closest('[data-cur]');
  if (named && root.contains(named)) return { el: named, key: `n.${named.getAttribute('data-cur')}` };
  const el = target.closest(INTERACTIVE) ?? target.closest(SECTIONS);
  if (!el || !root.contains(el) || el === root) return null;
  const parts: string[] = [];
  for (let n: Element | null = el; n && n !== root; n = n.parentElement) {
    const parent: Element | null = n.parentElement;
    if (!parent) return null;
    parts.push(`${n.tagName.toLowerCase()}${Array.prototype.indexOf.call(parent.children, n)}`);
  }
  const key = parts.reverse().join('>');
  return key.length <= CURSOR_KEY_MAX ? { el, key } : null;
}

const cache = new Map<string, Element>();
/** Finds the element a partner's key names on this page, or null if this page has no such element. */
export function resolveAnchor(key: string): Element | null {
  const hit = cache.get(key);
  if (hit?.isConnected) return hit;
  cache.delete(key);
  let el: Element | null = null;
  if (key.startsWith('n.')) {
    el = document.querySelector(`[data-cur="${CSS.escape(key.slice(2))}"]`);
  } else {
    el = appRoot();
    for (const part of key.split('>')) {
      const m = /^([a-z][a-z0-9-]*?)(\d+)$/.exec(part);
      const next: Element | undefined = m && el ? el.children[Number(m[2])] : undefined;
      if (!m || !next || next.tagName.toLowerCase() !== m[1]) return null; // layout differs here
      el = next;
    }
  }
  if (el) cache.set(key, el);
  return el;
}

// ------------------------------------------------------------------------------------ partner side

export type PartnerCursor = { a: string; x: number; y: number; mx: number; my: number };
type Listener = (kind: 'sparkle', at: PartnerCursor) => void;

class PartnerCursors {
  /** Latest position from the partner, or null when hidden. Read every frame by the overlay. */
  target: PartnerCursor | null = null;
  /** performance.now() of the last update, so the overlay can tell a fresh cursor from a stale one. */
  at = 0;
  private listeners = new Set<Listener>();

  onMessage(m: Extract<ServerMsg, { t: 'cursor' }>) {
    if (!m.a) {
      this.target = null;
      return;
    }
    this.target = { a: m.a, x: m.x, y: m.y, mx: m.mx, my: m.my };
    this.at = performance.now();
    if (m.c) for (const l of this.listeners) l('sparkle', this.target);
  }
  clear() {
    this.target = null;
    cache.clear();
  }
  subscribe(l: Listener) {
    this.listeners.add(l);
    return () => void this.listeners.delete(l);
  }
}
export const partnerCursors = new PartnerCursors();

// ------------------------------------------------------------------------------------- my side

/** Starts sending my pointer to my partner. Returns a stop function. */
export function startCursors(): () => void {
  let last = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let hideTimer: ReturnType<typeof setTimeout> | null = null;
  let pending: { x: number; y: number } | null = null;
  let shown = false;

  const canSend = () => {
    const s = useStore.getState();
    if (!s.room || s.room.scene === 'LOBBY') return false;
    return s.room.players.some((p) => p.id !== s.me && p.connected);
  };

  const sendAt = (cx: number, cy: number, click: boolean) => {
    if (!canSend()) return;
    const hit = anchorFor(document.elementFromPoint(cx, cy));
    const main = mainEl();
    if (!hit || !main) return hide();
    const r = hit.el.getBoundingClientRect(), mr = main.getBoundingClientRect();
    const f = (v: number) => Math.round(v * 10000) / 10000;
    net.send({
      t: 'cursor', a: hit.key,
      x: f((cx - r.left) / (r.width || 1)), y: f((cy - r.top) / (r.height || 1)),
      mx: f((cx - mr.left) / (mr.width || 1)), my: f((cy - mr.top) / (mr.height || 1)),
      ...(click ? { c: true } : {}),
    });
    shown = true;
    last = performance.now();
  };

  const flush = () => {
    timer = null;
    if (pending) sendAt(pending.x, pending.y, false);
    pending = null;
  };
  /** Throttled move, with a trailing send so the final resting spot always goes out. */
  const move = (x: number, y: number) => {
    cancelHide();
    pending = { x, y };
    const wait = SEND_EVERY_MS - (performance.now() - last);
    if (wait <= 0) {
      if (timer) clearTimeout(timer);
      flush();
    } else if (!timer) timer = setTimeout(flush, wait);
  };
  const press = (x: number, y: number) => {
    cancelHide();
    pending = null;
    if (timer) clearTimeout(timer), (timer = null);
    sendAt(x, y, true);
  };
  function cancelHide() {
    if (hideTimer) clearTimeout(hideTimer), (hideTimer = null);
  }
  function hide() {
    cancelHide();
    pending = null;
    if (timer) clearTimeout(timer), (timer = null);
    if (shown && useStore.getState().room) net.send({ t: 'cursor', a: '', x: 0, y: 0, mx: 0, my: 0 });
    shown = false;
  }

  // Mouse and pen: pointer events. Fingers: touch events, because pointer events are cancelled the
  // moment a drag turns into a page scroll, while touchmove keeps coming.
  const onPMove = (e: PointerEvent) => e.pointerType === 'mouse' && move(e.clientX, e.clientY);
  const onPDown = (e: PointerEvent) => e.pointerType !== 'touch' && press(e.clientX, e.clientY);
  const onPUp = (e: PointerEvent) => e.pointerType === 'pen' && hide();
  const onTStart = (e: TouchEvent) => {
    const t = e.touches[0];
    if (t) press(t.clientX, t.clientY);
  };
  const onTMove = (e: TouchEvent) => {
    const t = e.touches[0];
    if (t) move(t.clientX, t.clientY);
  };
  const onTEnd = (e: TouchEvent) => {
    if (e.touches.length) return;
    cancelHide();
    hideTimer = setTimeout(hide, 450); // leave a quick tap's heart up for a moment
  };
  const onOut = (e: MouseEvent) => {
    if (!e.relatedTarget) hide(); // left the window
  };
  const onVis = () => {
    if (document.hidden) hide();
  };

  const opts = { capture: true, passive: true } as const;
  const on: [EventTarget, string, EventListener][] = [
    [window, 'pointermove', onPMove as EventListener],
    [window, 'pointerdown', onPDown as EventListener],
    [window, 'pointerup', onPUp as EventListener],
    [window, 'touchstart', onTStart as EventListener],
    [window, 'touchmove', onTMove as EventListener],
    [window, 'touchend', onTEnd as EventListener],
    [window, 'touchcancel', onTEnd as EventListener],
    [document, 'mouseout', onOut as EventListener],
    [window, 'blur', hide],
    [document, 'visibilitychange', onVis],
  ];
  for (const [t, n, f] of on) t.addEventListener(n, f, opts);
  return () => {
    hide();
    for (const [t, n, f] of on) t.removeEventListener(n, f, opts);
  };
}
