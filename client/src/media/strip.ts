import { stripGeometry, type FilterKey, type Layout, type ThemeKey } from '@together/shared';
import { renderCell, roundRect, type CellPeople, paintCellBackground } from './compose';
import { fontsReady } from './fonts';
import { ctx2d, makeCanvas } from './frames';
import { hashString, mulberry32 } from './random';
import { heartPath, THEME_DEFS } from './themes';

export type StripSlot = { key: string; people: CellPeople } | null;
export type StripSpec = {
  layout: Layout;
  theme: ThemeKey;
  custom: { bg: string | null; fg: string | null };
  filter: FilterKey;
  slots: StripSlot[];
  names: [string, string];
  date: string; // already formatted
  seed: number;
};

// Finished cells are expensive (decode + filter); keep the recent ones.
const cellCache = new Map<string, HTMLCanvasElement>();
function cachedCell(key: string, make: () => HTMLCanvasElement) {
  let c = cellCache.get(key);
  if (!c) {
    c = make();
    cellCache.set(key, c);
    if (cellCache.size > 48) cellCache.delete(cellCache.keys().next().value!);
  } else {
    cellCache.delete(key);
    cellCache.set(key, c);
  }
  return c;
}
export const clearCellCache = () => cellCache.clear();

/** The strip without decorations, at print size × `scale`. */
export async function renderStrip(spec: StripSpec, scale = 1): Promise<HTMLCanvasElement> {
  await fontsReady();
  const g = stripGeometry(spec.layout);
  const t = THEME_DEFS[spec.theme];
  const out = makeCanvas(g.W * scale, g.H * scale);
  const c = ctx2d(out);
  c.scale(scale, scale);

  // strip background
  c.fillStyle = spec.custom.bg ?? t.strip;
  c.fillRect(0, 0, g.W, g.H);
  if (!spec.custom.bg && t.paintStrip) t.paintStrip(c, g.W, g.H, mulberry32(hashString(`${spec.theme}:strip`)));

  // photos
  g.cells.forEach((cell, j) => {
    const slot = spec.slots[j] ?? null;
    const w = Math.round(cell.w * scale), h = Math.round(cell.h * scale);
    const img = slot
      ? cachedCell(`${slot.key}|${spec.theme}|${spec.filter}|${spec.layout}|${j}|${w}x${h}`, () =>
          renderCell(spec.theme, spec.filter, slot.people, w, h, j, spec.seed))
      : emptyCell(spec.theme, w, h, j);
    c.save();
    roundRect(c, cell.x, cell.y, cell.w, cell.h, g.radius);
    c.clip();
    c.drawImage(img, cell.x, cell.y, cell.w, cell.h);
    c.restore();
    if (t.outline !== 'rgba(255,255,255,0)') {
      c.strokeStyle = t.outline;
      c.lineWidth = Math.max(3, g.W * 0.006);
      roundRect(c, cell.x, cell.y, cell.w, cell.h, g.radius);
      c.stroke();
    }
  });

  if (t.decorate) t.decorate(c, g, mulberry32(hashString(`${spec.theme}:${spec.layout}:deco`)));
  drawFooter(c, spec, g.W, g.footer);
  return out;
}

function emptyCell(theme: ThemeKey, w: number, h: number, slot: number) {
  const out = makeCanvas(w, h);
  const c = ctx2d(out);
  paintCellBackground(c, theme, out.width, out.height, slot);
  c.fillStyle = 'rgba(255,255,255,0.55)';
  heartPath(c, out.width / 2, out.height / 2, Math.min(out.width, out.height) * 0.18);
  c.fill();
  return out;
}

function drawFooter(
  c: CanvasRenderingContext2D, spec: StripSpec, W: number, f: { x: number; y: number; w: number; h: number },
) {
  const t = THEME_DEFS[spec.theme];
  const fg = spec.custom.fg ?? t.fg;
  const sub = spec.custom.fg ? withAlpha(spec.custom.fg, 0.7) : t.sub;
  const [a, b] = spec.names.map((n) => n || '♡');

  let size = Math.min(f.h * 0.27, W * 0.085);
  const heart = () => size * 0.75;
  const gap = () => size * 0.35;
  const measure = () => {
    c.font = `${size}px "Jua", "Nunito", sans-serif`;
    return c.measureText(a).width + c.measureText(b).width + heart() + gap() * 2;
  };
  while (measure() > W * 0.88 && size > 12) size *= 0.92;
  const total = measure();
  const y = f.y + f.h * 0.4;
  let x = (W - total) / 2;
  c.fillStyle = fg;
  c.textBaseline = 'middle';
  c.textAlign = 'left';
  c.fillText(a, x, y);
  x += c.measureText(a).width + gap();
  c.fillStyle = '#ff6f9a';
  heartPath(c, x + heart() / 2, y + size * 0.04, heart());
  c.fill();
  x += heart() + gap();
  c.fillStyle = fg;
  c.fillText(b, x, y);

  c.fillStyle = sub;
  c.textAlign = 'center';
  const small = Math.min(f.h * 0.12, W * 0.04);
  c.font = `800 ${small}px "Nunito", sans-serif`;
  spaced(c, spec.date, W / 2, f.y + f.h * 0.66, small * 0.12);
  c.font = `600 ${small * 0.7}px "Nunito", sans-serif`;
  spaced(c, t.footer ?? 'together booth', W / 2, f.y + f.h * 0.84, small * 0.18);
}

/** Letter-spaced centred text (ctx.letterSpacing isn't everywhere yet). */
function spaced(c: CanvasRenderingContext2D, s: string, cx: number, y: number, sp: number) {
  const chars = [...s];
  const widths = chars.map((ch) => c.measureText(ch).width);
  const total = widths.reduce((n, w) => n + w, 0) + sp * (chars.length - 1);
  let x = cx - total / 2;
  const align = c.textAlign;
  c.textAlign = 'left';
  chars.forEach((ch, i) => {
    c.fillText(ch, x, y);
    x += widths[i] + sp;
  });
  c.textAlign = align;
}

function withAlpha(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
}

/** "2026.12.08" in the first person's timezone, so both strips carry the same date. */
export function stripDate(ms: number | null, tz: string | undefined) {
  const d = new Date(ms ?? Date.now());
  try {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: tz || undefined, year: 'numeric', month: '2-digit', day: '2-digit' })
      .formatToParts(d);
    const get = (k: string) => parts.find((p) => p.type === k)?.value ?? '';
    return `${get('year')}.${get('month')}.${get('day')}`;
  } catch {
    return d.toISOString().slice(0, 10).replaceAll('-', '.');
  }
}
