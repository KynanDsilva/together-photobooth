import { useEffect, useRef } from 'react';
import { PLAYER_COLOR_HEX } from '@together/shared';
import { partnerCursors, resolveAnchor, type PartnerCursor } from '../cursors';
import { usePartner, useStore } from '../store';

const HEART = 'M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.7 4.5c2.2 0 3.7 1.2 4.6 2.6l.7 1 .7-1c.9-1.4 2.4-2.6 4.6-2.6 3.7 0 5.8 3.9 4.3 7.3C19.5 16.4 12 21 12 21z';
const EDGE = 12; // px kept between a clamped (off-screen) cursor and the window edge
const SPARKS = ['♥', '✦', '♥', '✧', '♥', '✦', '♥'];

/** Where a partner position lands on my page, in viewport px (null if it can't be placed). */
function locate(p: PartnerCursor): { x: number; y: number } | null {
  const el = resolveAnchor(p.a);
  if (el) {
    const r = el.getBoundingClientRect();
    if (r.width || r.height) return { x: r.left + p.x * r.width, y: r.top + p.y * r.height };
  }
  const main = document.querySelector('main');
  if (!main) return null;
  const r = main.getBoundingClientRect();
  return { x: r.left + p.mx * r.width, y: r.top + p.my * r.height };
}

/** True when the point is over the live camera stage while a shoot is running. */
function overShoot(x: number, y: number) {
  const room = useStore.getState().room;
  if (room?.scene !== 'BOOTH' || !room.shoot) return false;
  const st = document.querySelector('[data-cur="stage"]');
  if (!st) return false;
  const r = st.getBoundingClientRect();
  return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
}

/** My partner's live cursor (a heart with their name) and their click sparkles, over every screen. */
export function Cursors() {
  const partner = usePartner();
  const scene = useStore((s) => s.room?.scene);
  const layer = useRef<HTMLDivElement>(null);
  const heart = useRef<HTMLDivElement>(null);
  const color = partner ? PLAYER_COLOR_HEX[partner.color] : '#ff6f9a';
  const online = !!partner?.connected;

  // A new scene means a new page: the old anchor is meaningless until they move again.
  useEffect(() => partnerCursors.clear(), [scene]);
  useEffect(() => {
    if (!online) partnerCursors.clear();
  }, [online]);

  useEffect(() => {
    let raf = 0, prev = performance.now(), seen = 0;
    // Glide between updates by easing an offset toward zero. The offset is relative to where the
    // anchor is now, so when my page scrolls the heart moves with it instantly instead of trailing.
    let off: { x: number; y: number } | null = null;
    let pos = { x: 0, y: 0 };
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const el = heart.current;
      if (!el) return;
      const dt = now - prev;
      prev = now;
      const p = partnerCursors.target;
      const want = p && locate(p);
      if (!want || overShoot(want.x, want.y)) {
        el.classList.remove('on');
        if (!p) off = null; // next appearance snaps instead of gliding in from the old spot
        return;
      }
      if (!off) off = { x: 0, y: 0 };
      else if (partnerCursors.at !== seen) off = { x: pos.x - want.x, y: pos.y - want.y };
      seen = partnerCursors.at;
      const k = Math.exp(-dt / 55);
      off.x *= k;
      off.y *= k;
      pos = { x: want.x + off.x, y: want.y + off.y };
      const vw = window.innerWidth, vh = window.innerHeight;
      const cx = Math.min(vw - EDGE, Math.max(EDGE, pos.x)), cy = Math.min(vh - EDGE, Math.max(EDGE, pos.y));
      el.style.transform = `translate(${cx.toFixed(1)}px, ${cy.toFixed(1)}px)`;
      el.classList.add('on');
      el.classList.toggle('edge', cx !== pos.x || cy !== pos.y);
      el.classList.toggle('flip', cx > vw - 120); // keep the name pill on screen
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(
    () =>
      partnerCursors.subscribe((_, p) => {
        const at = locate(p), root = layer.current;
        if (!at || !root || overShoot(at.x, at.y)) return;
        const burst = document.createElement('div');
        burst.className = 'sparkle';
        burst.style.left = `${at.x}px`;
        burst.style.top = `${at.y}px`;
        SPARKS.forEach((ch, i) => {
          const s = document.createElement('span');
          const ang = (i / SPARKS.length) * Math.PI * 2 + Math.random() * 0.6;
          const dist = 26 + Math.random() * 22;
          s.textContent = ch;
          s.style.setProperty('--dx', `${(Math.cos(ang) * dist).toFixed(1)}px`);
          s.style.setProperty('--dy', `${(Math.sin(ang) * dist).toFixed(1)}px`);
          s.style.setProperty('--rot', `${Math.round(Math.random() * 120 - 60)}deg`);
          s.style.color = i % 2 ? '#fff' : color;
          s.style.fontSize = `${ch === '♥' ? 16 : 13}px`;
          burst.appendChild(s);
        });
        root.appendChild(burst);
        setTimeout(() => burst.remove(), 800);
      }),
    [color],
  );

  if (!partner) return null;
  return (
    <div className="cursors" ref={layer} aria-hidden>
      <div className="pcursor" ref={heart}>
        <svg viewBox="0 0 24 24" width="24" height="24">
          <path d={HEART} fill={color} stroke="#fff" strokeWidth="2.2" strokeLinejoin="round" />
        </svg>
        <span className="name" style={{ borderColor: color }}>{partner.name || 'your person'}</span>
      </div>
    </div>
  );
}
