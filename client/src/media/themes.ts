import type { StripGeometry, ThemeKey } from '@together/shared';
import { XMAS_THEMES } from './themes-xmas';

type Ctx = CanvasRenderingContext2D;
type Rng = () => number;

export type ThemeDef = {
  label: string;
  strip: string; // strip background colour
  fg: string; // footer text
  sub: string; // footer small text
  outline: string; // thin line around each photo
  swatch: [string, string]; // for the picker
  paintStrip?: (c: Ctx, W: number, H: number, rnd: Rng) => void;
  paintCell: (c: Ctx, w: number, h: number, rnd: Rng) => void; // the shared "place" behind both people
  decorate?: (c: Ctx, g: StripGeometry, rnd: Rng) => void; // drawn over the photo edges, under the footer
  footer?: string; // the small line at the very bottom (default 'together booth')
};

// ------------------------------------------------------------ little shapes
export function heartPath(c: Ctx, x: number, y: number, s: number) {
  // s = width; (x, y) = centre
  const h = s * 0.9;
  c.beginPath();
  c.moveTo(x, y + h * 0.42);
  c.bezierCurveTo(x - s * 0.7, y - h * 0.05, x - s * 0.35, y - h * 0.62, x, y - h * 0.22);
  c.bezierCurveTo(x + s * 0.35, y - h * 0.62, x + s * 0.7, y - h * 0.05, x, y + h * 0.42);
  c.closePath();
}
function sparkle(c: Ctx, x: number, y: number, r: number) {
  c.beginPath();
  c.moveTo(x, y - r);
  c.quadraticCurveTo(x + r * 0.15, y - r * 0.15, x + r, y);
  c.quadraticCurveTo(x + r * 0.15, y + r * 0.15, x, y + r);
  c.quadraticCurveTo(x - r * 0.15, y + r * 0.15, x - r, y);
  c.quadraticCurveTo(x - r * 0.15, y - r * 0.15, x, y - r);
  c.fill();
}
function cloud(c: Ctx, x: number, y: number, s: number) {
  c.beginPath();
  c.arc(x - s * 0.35, y + s * 0.05, s * 0.28, 0, Math.PI * 2);
  c.arc(x, y - s * 0.12, s * 0.38, 0, Math.PI * 2);
  c.arc(x + s * 0.38, y + s * 0.05, s * 0.26, 0, Math.PI * 2);
  c.rect(x - s * 0.35, y, s * 0.73, s * 0.3);
  c.fill();
}
function vgrad(c: Ctx, h: number, stops: [number, string][]) {
  const g = c.createLinearGradient(0, 0, 0, h);
  for (const [o, col] of stops) g.addColorStop(o, col);
  return g;
}
function scatter(rnd: Rng, n: number, w: number, h: number, draw: (x: number, y: number, k: number) => void) {
  for (let i = 0; i < n; i++) draw(rnd() * w, rnd() * h, rnd());
}
function dots(c: Ctx, w: number, h: number, step: number, r: number, color: string) {
  c.fillStyle = color;
  for (let y = step / 2, row = 0; y < h + step; y += step, row++)
    for (let x = (row % 2 ? step / 2 : 0); x < w + step; x += step) {
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.fill();
    }
}
function gingham(c: Ctx, w: number, h: number, step: number, color: string) {
  c.fillStyle = color;
  for (let x = 0; x < w; x += step * 2) c.fillRect(x, 0, step, h);
  for (let y = 0; y < h; y += step * 2) c.fillRect(0, y, w, step);
}

// ------------------------------------------------------------ the themes
export const THEME_DEFS: Record<ThemeKey, ThemeDef> = {
  strawberry: {
    label: 'Strawberry milk', strip: '#ffc8d8', fg: '#b4456b', sub: 'rgba(180,69,107,0.65)', outline: 'rgba(255,255,255,0.85)',
    swatch: ['#ffc8d8', '#fff3f6'],
    paintStrip: (c, W, H) => dots(c, W, H, W * 0.06, W * 0.008, 'rgba(255,255,255,0.7)'),
    paintCell: (c, w, h, rnd) => {
      c.fillStyle = vgrad(c, h, [[0, '#ffdce8'], [1, '#fff6f1']]);
      c.fillRect(0, 0, w, h);
      scatter(rnd, 14, w, h * 0.55, (x, y, k) => {
        c.fillStyle = k > 0.5 ? 'rgba(255,143,177,0.35)' : 'rgba(255,255,255,0.8)';
        heartPath(c, x, y, Math.min(w, h) * (0.04 + k * 0.05));
        c.fill();
      });
    },
  },
  sky: {
    label: 'Blue sky', strip: '#bfdcff', fg: '#3d6fae', sub: 'rgba(61,111,174,0.65)', outline: 'rgba(255,255,255,0.85)',
    swatch: ['#bfdcff', '#eef7ff'],
    paintStrip: (c, W, H, rnd) => {
      c.fillStyle = 'rgba(255,255,255,0.55)';
      scatter(rnd, 10, W, H, (x, y, k) => cloud(c, x, y, W * (0.08 + k * 0.06)));
    },
    paintCell: (c, w, h, rnd) => {
      c.fillStyle = vgrad(c, h, [[0, '#a9d4ff'], [0.65, '#dff0ff'], [1, '#f4fbff']]);
      c.fillRect(0, 0, w, h);
      c.fillStyle = 'rgba(255,255,255,0.92)';
      const m = Math.min(w, h);
      cloud(c, w * (0.1 + rnd() * 0.15), h * 0.2, m * 0.3);
      cloud(c, w * (0.72 + rnd() * 0.15), h * 0.14, m * 0.24);
      cloud(c, w * (0.45 + rnd() * 0.1), h * 0.08, m * 0.16);
      c.fillStyle = 'rgba(255,255,255,0.75)';
      cloud(c, w * 0.08, h * 0.95, m * 0.4);
      cloud(c, w * 0.92, h * 0.97, m * 0.45);
    },
  },
  matcha: {
    label: 'Matcha latte', strip: '#cfe9d2', fg: '#3f7a53', sub: 'rgba(63,122,83,0.65)', outline: 'rgba(255,255,255,0.85)',
    swatch: ['#cfe9d2', '#f4fbf1'],
    paintStrip: (c, W, H) => {
      c.fillStyle = 'rgba(255,255,255,0.35)';
      for (let x = 0; x < W; x += W * 0.1) c.fillRect(x, 0, W * 0.05, H);
    },
    paintCell: (c, w, h) => {
      c.fillStyle = vgrad(c, h, [[0, '#d8f0dc'], [1, '#f6fcf2']]);
      c.fillRect(0, 0, w, h);
      dots(c, w, h, Math.min(w, h) * 0.12, Math.min(w, h) * 0.012, 'rgba(111,190,140,0.28)');
    },
  },
  butter: {
    label: 'Butter picnic', strip: '#fff1b8', fg: '#a07214', sub: 'rgba(160,114,20,0.65)', outline: 'rgba(255,255,255,0.9)',
    swatch: ['#fff1b8', '#fffdf2'],
    paintStrip: (c, W, H) => gingham(c, W, H, W * 0.035, 'rgba(245,201,76,0.22)'),
    paintCell: (c, w, h, rnd) => {
      c.fillStyle = '#fffaf0';
      c.fillRect(0, 0, w, h);
      gingham(c, w, h, Math.min(w, h) * 0.06, 'rgba(245,201,76,0.13)');
      c.fillStyle = 'rgba(245,190,60,0.55)';
      scatter(rnd, 9, w, h * 0.5, (x, y, k) => sparkle(c, x, y, Math.min(w, h) * (0.02 + k * 0.025)));
    },
  },
  lilac: {
    label: 'Lilac dream', strip: '#dccfff', fg: '#6a4fb3', sub: 'rgba(106,79,179,0.65)', outline: 'rgba(255,255,255,0.85)',
    swatch: ['#dccfff', '#f8f4ff'],
    paintStrip: (c, W, H, rnd) => {
      c.fillStyle = 'rgba(255,255,255,0.7)';
      scatter(rnd, 40, W, H, (x, y, k) => sparkle(c, x, y, W * (0.008 + k * 0.012)));
    },
    paintCell: (c, w, h, rnd) => {
      c.fillStyle = vgrad(c, h, [[0, '#e4d9ff'], [1, '#fbf8ff']]);
      c.fillRect(0, 0, w, h);
      c.fillStyle = 'rgba(183,156,255,0.45)';
      scatter(rnd, 16, w, h * 0.6, (x, y, k) => sparkle(c, x, y, Math.min(w, h) * (0.015 + k * 0.03)));
    },
  },
  peach: {
    label: 'Peach sunset', strip: '#ffd3bd', fg: '#b4573a', sub: 'rgba(180,87,58,0.65)', outline: 'rgba(255,255,255,0.85)',
    swatch: ['#ffd3bd', '#fff4ec'],
    paintCell: (c, w, h) => {
      c.fillStyle = vgrad(c, h, [[0, '#ffc6a6'], [0.55, '#ffe3cf'], [1, '#fff3ea']]);
      c.fillRect(0, 0, w, h);
      const m = Math.min(w, h);
      c.fillStyle = 'rgba(255,240,200,0.75)';
      c.beginPath();
      c.arc(w * 0.5, h * 0.62, m * 0.32, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = 'rgba(255,170,130,0.35)';
      c.fillRect(0, h * 0.78, w, h * 0.22);
    },
  },
  night: {
    label: 'Starry date', strip: '#262c5e', fg: '#fff1d6', sub: 'rgba(255,241,214,0.7)', outline: 'rgba(255,241,214,0.5)',
    swatch: ['#262c5e', '#5a5ea8'],
    paintStrip: (c, W, H, rnd) => {
      c.fillStyle = 'rgba(255,241,214,0.75)';
      scatter(rnd, 70, W, H, (x, y, k) => {
        c.beginPath();
        c.arc(x, y, W * (0.002 + k * 0.004), 0, Math.PI * 2);
        c.fill();
      });
    },
    paintCell: (c, w, h, rnd) => {
      c.fillStyle = vgrad(c, h, [[0, '#2b3170'], [1, '#6b64b0']]);
      c.fillRect(0, 0, w, h);
      const m = Math.min(w, h);
      c.fillStyle = 'rgba(255,245,220,0.9)';
      scatter(rnd, 40, w, h * 0.7, (x, y, k) => {
        if (k > 0.85) sparkle(c, x, y, m * 0.025);
        else {
          c.beginPath();
          c.arc(x, y, m * (0.003 + k * 0.004), 0, Math.PI * 2);
          c.fill();
        }
      });
      // crescent moon
      c.beginPath();
      c.arc(w * 0.86, h * 0.17, m * 0.09, 0, Math.PI * 2);
      c.fillStyle = '#fff1c1';
      c.fill();
      c.globalCompositeOperation = 'destination-out';
      c.beginPath();
      c.arc(w * 0.83, h * 0.15, m * 0.08, 0, Math.PI * 2);
      c.fill();
      c.globalCompositeOperation = 'source-over';
      c.fillStyle = vgrad(c, h, [[0, '#2b3170'], [1, '#6b64b0']]);
      c.globalCompositeOperation = 'destination-over';
      c.fillRect(0, 0, w, h);
      c.globalCompositeOperation = 'source-over';
    },
  },
  film: {
    label: 'Classic booth', strip: '#151515', fg: '#f4f1ea', sub: 'rgba(244,241,234,0.6)', outline: 'rgba(255,255,255,0)',
    swatch: ['#151515', '#bdbdbd'],
    paintCell: (c, w, h) => {
      const g = c.createRadialGradient(w / 2, h * 0.45, 0, w / 2, h * 0.45, Math.max(w, h) * 0.75);
      g.addColorStop(0, '#e6e4df');
      g.addColorStop(1, '#9d9b97');
      c.fillStyle = g;
      c.fillRect(0, 0, w, h);
    },
  },
  ...XMAS_THEMES,
};
