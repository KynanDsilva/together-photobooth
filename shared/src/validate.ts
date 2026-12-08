import {
  DECO_FONTS, DECO_LIMITS, NAME_MAX, STICKERS,
  type DecoItem, type DecoPatch, type StickerKey,
} from './protocol';

const HEX = /^#[0-9a-fA-F]{6}$/;
export const isHexColor = (v: unknown): v is string => typeof v === 'string' && HEX.test(v);

const num = (v: unknown, lo: number, hi: number): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : null;

const isId = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 24;

export function cleanName(v: unknown): string {
  if (typeof v !== 'string') return '';
  // Collapse whitespace, strip control characters, cap length by code points (emoji-safe).
  const s = v.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim();
  return [...s].slice(0, NAME_MAX).join('');
}

/** Returns a safe copy of a decoration item, or null if it is malformed. */
export function cleanDecoItem(raw: unknown): DecoItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (!isId(o.id)) return null;
  if (o.type === 'sticker') {
    const x = num(o.x, -0.2, 1.2), y = num(o.y, -0.2, 1.2), s = num(o.s, 0.03, 1), r = num(o.r, -10, 10);
    if (x === null || y === null || s === null || r === null) return null;
    if (!STICKERS.includes(o.k as never)) return null;
    return { id: o.id, type: 'sticker', k: o.k as StickerKey, x, y, s, r };
  }
  if (o.type === 'text') {
    const x = num(o.x, -0.2, 1.2), y = num(o.y, -0.2, 1.2), s = num(o.s, 0.02, 0.5), r = num(o.r, -10, 10);
    if (x === null || y === null || s === null || r === null) return null;
    if (typeof o.text !== 'string') return null;
    const text = [...o.text.replace(/[\u0000-\u001f\u007f]/g, '')].slice(0, DECO_LIMITS.textLen).join('');
    if (!text.trim()) return null;
    if (!DECO_FONTS.includes(o.font as never) || !isHexColor(o.color)) return null;
    return { id: o.id, type: 'text', text, x, y, s, r, font: o.font as never, color: o.color };
  }
  if (o.type === 'stroke') {
    const w = num(o.w, 0.002, 0.2);
    if (w === null || !isHexColor(o.color) || typeof o.erase !== 'boolean') return null;
    if (!Array.isArray(o.pts) || o.pts.length < 2 || o.pts.length % 2) return null;
    if (o.pts.length > DECO_LIMITS.points * 2) return null;
    const pts: number[] = [];
    for (const p of o.pts) {
      const v = num(p, -0.2, 1.2);
      if (v === null) return null;
      pts.push(Math.round(v * 10000) / 10000);
    }
    return { id: o.id, type: 'stroke', color: o.color, w, erase: o.erase, pts };
  }
  return null;
}

export function cleanDecoPatch(raw: unknown): DecoPatch | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const p: DecoPatch = {};
  if (o.x !== undefined) { const v = num(o.x, -0.2, 1.2); if (v === null) return null; p.x = v; }
  if (o.y !== undefined) { const v = num(o.y, -0.2, 1.2); if (v === null) return null; p.y = v; }
  if (o.s !== undefined) { const v = num(o.s, 0.02, 1); if (v === null) return null; p.s = v; }
  if (o.r !== undefined) { const v = num(o.r, -10, 10); if (v === null) return null; p.r = v; }
  if (o.toFront === true) p.toFront = true;
  return p;
}

/** Would adding `item` break the per-kind limits? */
export function decoFull(items: DecoItem[], item: DecoItem): boolean {
  const n = items.filter((i) => i.type === item.type).length;
  const cap = item.type === 'sticker' ? DECO_LIMITS.stickers : item.type === 'text' ? DECO_LIMITS.texts : DECO_LIMITS.strokes;
  return n >= cap;
}

/** Apply an (already cleaned) patch. Text items share x/y/s/r with stickers; strokes ignore it. */
export function applyDecoPatch(items: DecoItem[], id: string, patch: DecoPatch): DecoItem[] {
  const i = items.findIndex((d) => d.id === id);
  if (i < 0) return items;
  const cur = items[i];
  if (cur.type === 'stroke') return items;
  const { toFront, ...rest } = patch;
  const next = { ...cur, ...rest } as DecoItem;
  const out = items.slice();
  if (toFront) {
    out.splice(i, 1);
    out.push(next);
  } else out[i] = next;
  return out;
}
