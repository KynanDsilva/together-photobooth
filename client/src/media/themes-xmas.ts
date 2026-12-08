import type { Rect } from '@together/shared';
import type { ThemeDef } from './themes';

// Three Christmas themes, all original and drawn in code like the others:
//   jingle — cute pastel living room (tree, frosty window, garland)
//   cozy   — classic warm room (fireplace, wreath, golden fairy lights)
//   snowy  — snowy night outdoors (hills, pines, a cottage with a lit window, falling snow)
// People stand in the lower middle of each photo, so the scenery that should stay visible lives
// across the top, at the far edges, and in the gap between the two heads.

type Ctx = CanvasRenderingContext2D;
type Rng = () => number;
const TAU = Math.PI * 2;

// ------------------------------------------------------------------ shared shapes
function vgrad(c: Ctx, y0: number, y1: number, stops: [number, string][]) {
  const g = c.createLinearGradient(0, y0, 0, y1);
  for (const [o, col] of stops) g.addColorStop(o, col);
  return g;
}

function rrect(c: Ctx, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

/** A soft glowing bulb; `rgb` like '255,214,92'. */
function bulb(c: Ctx, x: number, y: number, r: number, rgb: string, glow = 3) {
  const g = c.createRadialGradient(x, y, 0, x, y, r * glow);
  g.addColorStop(0, `rgba(${rgb},0.55)`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  c.fillStyle = g;
  c.beginPath();
  c.arc(x, y, r * glow, 0, TAU);
  c.fill();
  c.fillStyle = `rgb(${rgb})`;
  c.beginPath();
  c.ellipse(x, y, r * 0.78, r, 0, 0, TAU);
  c.fill();
  c.fillStyle = 'rgba(255,255,255,0.7)';
  c.beginPath();
  c.arc(x - r * 0.25, y - r * 0.35, r * 0.22, 0, TAU);
  c.fill();
}

/** A sagging string of lights from (x0,y0) to (x1,y1). */
function lightString(
  c: Ctx, x0: number, y0: number, x1: number, y1: number, sag: number, n: number, r: number, colors: string[], wire: string,
) {
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2 + sag;
  c.strokeStyle = wire;
  c.lineWidth = Math.max(1.5, r * 0.28);
  c.beginPath();
  c.moveTo(x0, y0);
  c.quadraticCurveTo(cx, cy, x1, y1);
  c.stroke();
  for (let i = 1; i < n; i++) {
    const t = i / n, u = 1 - t;
    const x = u * u * x0 + 2 * u * t * cx + t * t * x1;
    const y = u * u * y0 + 2 * u * t * cy + t * t * y1;
    bulb(c, x, y + r * 0.9, r, colors[i % colors.length]);
  }
}

function snowflake(c: Ctx, x: number, y: number, r: number, color: string) {
  c.save();
  c.translate(x, y);
  c.strokeStyle = color;
  c.lineWidth = Math.max(1, r * 0.16);
  c.lineCap = 'round';
  c.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    c.moveTo(0, 0);
    c.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    const bx = Math.cos(a) * r * 0.58, by = Math.sin(a) * r * 0.58;
    for (const s of [-1, 1]) {
      const b = a + s * 0.7;
      c.moveTo(bx, by);
      c.lineTo(bx + Math.cos(b) * r * 0.32, by + Math.sin(b) * r * 0.32);
    }
  }
  c.stroke();
  c.restore();
}

/** Falling snow: soft round flakes of a few sizes. */
function snowfall(c: Ctx, rnd: Rng, w: number, h: number, n: number, m: number, alpha = 0.9) {
  for (let i = 0; i < n; i++) {
    const x = rnd() * w, y = rnd() * h, k = rnd();
    c.fillStyle = `rgba(255,255,255,${(alpha * (0.45 + k * 0.55)).toFixed(2)})`;
    c.beginPath();
    c.arc(x, y, m * (0.004 + k * 0.009), 0, TAU);
    c.fill();
  }
}

/** A pine tree in three tiers. (cx, top) is the tip; `snow` adds white caps. */
function pine(c: Ctx, cx: number, top: number, bottom: number, width: number, fill: string, dark: string, snow = false) {
  const hgt = bottom - top;
  c.fillStyle = dark;
  c.fillRect(cx - width * 0.06, bottom - hgt * 0.1, width * 0.12, hgt * 0.12);
  const tiers = [
    [0.0, 0.42, 0.55],
    [0.22, 0.68, 0.8],
    [0.42, 0.92, 1.0],
  ];
  for (const [t0, t1, wf] of tiers) {
    const yTop = top + hgt * t0, yBot = top + hgt * t1, half = (width * wf) / 2;
    c.fillStyle = fill;
    c.beginPath();
    c.moveTo(cx, yTop);
    c.quadraticCurveTo(cx + half * 0.35, yTop + (yBot - yTop) * 0.5, cx + half, yBot);
    c.quadraticCurveTo(cx, yBot + hgt * 0.045, cx - half, yBot);
    c.quadraticCurveTo(cx - half * 0.35, yTop + (yBot - yTop) * 0.5, cx, yTop);
    c.fill();
    if (snow) {
      c.fillStyle = 'rgba(255,255,255,0.92)';
      c.beginPath();
      c.moveTo(cx, yTop);
      c.quadraticCurveTo(cx + half * 0.2, yTop + (yBot - yTop) * 0.25, cx + half * 0.45, yTop + (yBot - yTop) * 0.42);
      c.quadraticCurveTo(cx, yTop + (yBot - yTop) * 0.34, cx - half * 0.45, yTop + (yBot - yTop) * 0.42);
      c.quadraticCurveTo(cx - half * 0.2, yTop + (yBot - yTop) * 0.25, cx, yTop);
      c.fill();
    }
  }
}

function star5(c: Ctx, x: number, y: number, r: number) {
  c.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r * 0.45 : r;
    const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr;
    if (i) c.lineTo(px, py);
    else c.moveTo(px, py);
  }
  c.closePath();
  c.fill();
}

/** A holly sprig: two spiky leaves and three berries, centred on (x, y), `s` across. */
function holly(c: Ctx, x: number, y: number, s: number, rot: number, leaf = '#3f8f5a', berry = '#e2384d') {
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  for (const side of [-1, 1]) {
    c.save();
    c.rotate(side * 0.55);
    c.fillStyle = leaf;
    c.beginPath();
    // a leaf pointing up from the centre, with three points along each edge
    const L = s * 0.5, W = s * 0.17;
    c.moveTo(0, 0);
    for (let i = 1; i <= 3; i++) c.quadraticCurveTo(W * 0.4, -L * (i - 0.5) / 3, W, -L * i / 3.2);
    c.quadraticCurveTo(W * 0.3, -L * 0.98, 0, -L);
    c.quadraticCurveTo(-W * 0.3, -L * 0.98, -W, -L * 3 / 3.2);
    for (let i = 2; i >= 0; i--) c.quadraticCurveTo(-W * 0.4, -L * (i + 0.5) / 3, -W, -L * i / 3.2);
    c.closePath();
    c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.35)';
    c.lineWidth = Math.max(1, s * 0.015);
    c.beginPath();
    c.moveTo(0, -L * 0.1);
    c.lineTo(0, -L * 0.85);
    c.stroke();
    c.restore();
  }
  for (const [bx, by] of [[0, -s * 0.02], [-s * 0.09, s * 0.05], [s * 0.09, s * 0.05]]) {
    c.fillStyle = berry;
    c.beginPath();
    c.arc(bx, by, s * 0.075, 0, TAU);
    c.fill();
    c.fillStyle = 'rgba(255,255,255,0.65)';
    c.beginPath();
    c.arc(bx - s * 0.025, by - s * 0.025, s * 0.022, 0, TAU);
    c.fill();
  }
  c.restore();
}

/** Holly in the outer corners of the photo area (over the cell edges). */
function hollyCorners(c: Ctx, cells: Rect[], W: number, leaf?: string, berry?: string) {
  const first = cells[0], last = cells[cells.length - 1];
  const left = Math.min(...cells.map((r) => r.x)), right = Math.max(...cells.map((r) => r.x + r.w));
  const top = first.y, bottom = last.y + last.h;
  const s = W * (W < 800 ? 0.13 : 0.085);
  holly(c, left + s * 0.12, top + s * 0.12, s, -0.8, leaf, berry);
  holly(c, right - s * 0.12, top + s * 0.12, s, 0.8, leaf, berry);
  holly(c, left + s * 0.12, bottom - s * 0.1, s, -2.35, leaf, berry);
  holly(c, right - s * 0.12, bottom - s * 0.1, s, 2.35, leaf, berry);
}

// ------------------------------------------------------------------ jingle: pastel living room
function paintJingleCell(c: Ctx, w: number, h: number, rnd: Rng) {
  const m = Math.min(w, h);
  // wall with soft candy-stripe wallpaper
  c.fillStyle = vgrad(c, 0, h, [[0, '#ffe9ec'], [1, '#fff6ef']]);
  c.fillRect(0, 0, w, h);
  c.fillStyle = 'rgba(255,170,190,0.13)';
  const stripe = m * 0.07;
  for (let x = -stripe; x < w; x += stripe * 2.4) c.fillRect(x, 0, stripe, h);
  // floor
  c.fillStyle = '#f7d9cf';
  c.fillRect(0, h * 0.84, w, h * 0.16);
  c.fillStyle = 'rgba(255,255,255,0.35)';
  c.fillRect(0, h * 0.84, w, m * 0.012);

  // frosty window, top left
  const wx = w * 0.03, wy = h * 0.1, ww = w * 0.24, wh = h * 0.46;
  c.fillStyle = '#ffffff';
  rrect(c, wx - m * 0.015, wy - m * 0.015, ww + m * 0.03, wh + m * 0.03, m * 0.03);
  c.fill();
  c.save();
  rrect(c, wx, wy, ww, wh, m * 0.02);
  c.clip();
  c.fillStyle = vgrad(c, wy, wy + wh, [[0, '#a9cdf5'], [1, '#e3f1ff']]);
  c.fillRect(wx, wy, ww, wh);
  for (let i = 0; i < 26; i++) {
    c.fillStyle = 'rgba(255,255,255,0.9)';
    c.beginPath();
    c.arc(wx + rnd() * ww, wy + rnd() * wh, m * (0.004 + rnd() * 0.007), 0, TAU);
    c.fill();
  }
  c.fillStyle = '#ffffff'; // snow drift on the sill outside
  c.beginPath();
  c.ellipse(wx + ww * 0.5, wy + wh, ww * 0.6, wh * 0.1, 0, Math.PI, 0);
  c.fill();
  c.restore();
  c.fillStyle = '#ffffff'; // window bars
  c.fillRect(wx + ww / 2 - m * 0.006, wy, m * 0.012, wh);
  c.fillRect(wx, wy + wh * 0.45, ww, m * 0.012);

  // pastel tree, right edge
  const tx = w * 0.9, tTop = h * 0.14, tBot = h * 0.88, tw = w * 0.26;
  c.fillStyle = '#ffe58a';
  star5(c, tx, tTop - m * 0.005, m * 0.045);
  pine(c, tx, tTop + m * 0.02, tBot, tw, '#8fd8b5', '#c79a7c');
  const orn = ['#ff9fbd', '#ffd65c', '#9fcbff', '#ffffff', '#b79cff'];
  for (let i = 0; i < 14; i++) {
    const t = 0.15 + rnd() * 0.75;
    const y = tTop + (tBot - tTop) * t;
    const half = tw * 0.5 * Math.min(1, t * 1.05);
    c.fillStyle = orn[i % orn.length];
    c.beginPath();
    c.arc(tx + (rnd() * 2 - 1) * half * 0.75, y, m * 0.017, 0, TAU);
    c.fill();
  }

  // garland across the top
  const colors = ['255,143,177', '255,214,92', '124,183,255', '111,211,168'];
  c.strokeStyle = '#7cc79f';
  c.lineWidth = m * 0.022;
  c.lineCap = 'round';
  for (const [x0, x1] of [[-w * 0.02, w * 0.5], [w * 0.5, w * 1.02]]) {
    c.beginPath();
    c.moveTo(x0, h * 0.02);
    c.quadraticCurveTo((x0 + x1) / 2, h * 0.16, x1, h * 0.02);
    c.stroke();
  }
  lightString(c, -w * 0.02, h * 0.02, w * 0.5, h * 0.02, h * 0.14, 7, m * 0.014, colors, 'rgba(0,0,0,0)');
  lightString(c, w * 0.5, h * 0.02, w * 1.02, h * 0.02, h * 0.14, 7, m * 0.014, colors, 'rgba(0,0,0,0)');
  // a bow where the garland meets
  c.fillStyle = '#ff7fa3';
  for (const s of [-1, 1]) {
    c.beginPath();
    c.ellipse(w * 0.5 + s * m * 0.03, h * 0.035, m * 0.03, m * 0.018, s * 0.4, 0, TAU);
    c.fill();
  }
  c.beginPath();
  c.arc(w * 0.5, h * 0.035, m * 0.014, 0, TAU);
  c.fill();

  // a few sparkles in the gap between the two heads
  c.fillStyle = 'rgba(255,214,92,0.8)';
  for (let i = 0; i < 4; i++) star5(c, w * (0.44 + rnd() * 0.12), h * (0.22 + rnd() * 0.25), m * (0.012 + rnd() * 0.01));
}

// ------------------------------------------------------------------ cozy: fireplace room
function paintCozyCell(c: Ctx, w: number, h: number, rnd: Rng) {
  const m = Math.min(w, h);
  // warm red wall with subtle stripes and a wood panel below
  c.fillStyle = vgrad(c, 0, h, [[0, '#8e2430'], [1, '#6c1824']]);
  c.fillRect(0, 0, w, h);
  c.fillStyle = 'rgba(255,255,255,0.045)';
  const st = m * 0.05;
  for (let x = 0; x < w; x += st * 2) c.fillRect(x, 0, st, h);
  c.fillStyle = '#5a3324';
  c.fillRect(0, h * 0.8, w, h * 0.2);
  c.fillStyle = 'rgba(255,220,170,0.12)';
  c.fillRect(0, h * 0.8, w, m * 0.01);

  // fireplace at the left edge
  const fx = -w * 0.02, fw = w * 0.2, fy = h * 0.48, fh = h * 0.52;
  c.fillStyle = '#b5553f';
  c.fillRect(fx, fy, fw, fh);
  c.strokeStyle = 'rgba(70,25,18,0.35)';
  c.lineWidth = Math.max(1, m * 0.004);
  for (let y = fy, row = 0; y < fy + fh; y += m * 0.045, row++) {
    c.beginPath();
    c.moveTo(fx, y);
    c.lineTo(fx + fw, y);
    c.stroke();
    for (let x = fx + (row % 2 ? m * 0.04 : 0); x < fx + fw; x += m * 0.08) {
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x, y + m * 0.045);
      c.stroke();
    }
  }
  c.fillStyle = '#efe2cf'; // mantel
  c.fillRect(fx - m * 0.01, fy - m * 0.035, fw + m * 0.04, m * 0.04);
  const ox = fx + fw * 0.2, ow = fw * 0.62, oy = fy + fh * 0.32; // opening
  c.fillStyle = '#2a1410';
  c.beginPath();
  c.moveTo(ox, h);
  c.lineTo(ox, oy + ow * 0.4);
  c.arc(ox + ow / 2, oy + ow * 0.4, ow / 2, Math.PI, 0);
  c.lineTo(ox + ow, h);
  c.fill();
  const fire = c.createRadialGradient(ox + ow / 2, h * 0.9, 0, ox + ow / 2, h * 0.9, ow * 0.8);
  fire.addColorStop(0, 'rgba(255,200,90,0.95)');
  fire.addColorStop(0.5, 'rgba(255,120,40,0.7)');
  fire.addColorStop(1, 'rgba(255,90,30,0)');
  c.fillStyle = fire;
  c.beginPath();
  c.arc(ox + ow / 2, h * 0.9, ow * 0.8, 0, TAU);
  c.fill();
  // stockings on the mantel
  const sc = ['#e2384d', '#3f8f5a'];
  for (let i = 0; i < 2; i++) {
    const sx = fx + fw * (0.3 + i * 0.4), sy = fy - m * 0.01;
    c.fillStyle = sc[i];
    c.beginPath();
    c.moveTo(sx - m * 0.02, sy);
    c.lineTo(sx + m * 0.02, sy);
    c.lineTo(sx + m * 0.02, sy + m * 0.08);
    c.quadraticCurveTo(sx + m * 0.06, sy + m * 0.085, sx + m * 0.055, sy + m * 0.11);
    c.quadraticCurveTo(sx + m * 0.01, sy + m * 0.13, sx - m * 0.02, sy + m * 0.1);
    c.closePath();
    c.fill();
    c.fillStyle = '#f7f3ec';
    c.fillRect(sx - m * 0.024, sy, m * 0.048, m * 0.022);
  }

  // tree on the right edge with golden lights
  const tx = w * 0.92, tTop = h * 0.12, tBot = h * 0.9, tw = w * 0.28;
  pine(c, tx, tTop, tBot, tw, '#2f6b45', '#4a2c1e');
  for (let i = 0; i < 18; i++) {
    const t = 0.12 + rnd() * 0.82;
    const half = tw * 0.5 * Math.min(1, t * 1.05);
    bulb(c, tx + (rnd() * 2 - 1) * half * 0.75, tTop + (tBot - tTop) * t, m * 0.008, rnd() > 0.3 ? '255,214,120' : '255,120,110', 3.5);
  }
  c.fillStyle = '#ffd66b';
  star5(c, tx, tTop, m * 0.04);

  // wreath between the two heads
  const wx = w * 0.5, wy = h * 0.26, wr = m * 0.085;
  c.lineWidth = wr * 0.55;
  c.strokeStyle = '#2f6b45';
  c.beginPath();
  c.arc(wx, wy, wr, 0, TAU);
  c.stroke();
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU;
    c.fillStyle = i % 2 ? '#3f8f5a' : '#24573a';
    c.beginPath();
    c.ellipse(wx + Math.cos(a) * wr, wy + Math.sin(a) * wr, wr * 0.22, wr * 0.12, a + 0.8, 0, TAU);
    c.fill();
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + 0.3;
    c.fillStyle = '#e2384d';
    c.beginPath();
    c.arc(wx + Math.cos(a) * wr * 1.05, wy + Math.sin(a) * wr * 1.05, wr * 0.09, 0, TAU);
    c.fill();
  }
  c.fillStyle = '#e2384d'; // bow
  for (const s of [-1, 1]) {
    c.beginPath();
    c.ellipse(wx + s * wr * 0.32, wy + wr * 0.95, wr * 0.3, wr * 0.18, s * 0.5, 0, TAU);
    c.fill();
  }

  // golden fairy lights across the top
  const gold = ['255,214,120', '255,236,170', '255,190,90'];
  lightString(c, -w * 0.02, h * 0.03, w * 0.52, h * 0.05, h * 0.1, 10, m * 0.012, gold, 'rgba(40,20,10,0.6)');
  lightString(c, w * 0.48, h * 0.05, w * 1.02, h * 0.02, h * 0.1, 10, m * 0.012, gold, 'rgba(40,20,10,0.6)');

  // warm glow over everything
  const glow = c.createRadialGradient(w * 0.5, h * 0.55, 0, w * 0.5, h * 0.55, Math.max(w, h) * 0.75);
  glow.addColorStop(0, 'rgba(255,190,120,0.12)');
  glow.addColorStop(1, 'rgba(40,0,10,0.25)');
  c.fillStyle = glow;
  c.fillRect(0, 0, w, h);
}

/** Strings of lights running down the strip's side margins. */
function sideLights(c: Ctx, cells: Rect[], W: number, rnd: Rng) {
  const left = Math.min(...cells.map((r) => r.x)), right = Math.max(...cells.map((r) => r.x + r.w));
  const top = cells[0].y, bottom = cells[cells.length - 1].y + cells[cells.length - 1].h;
  const r = Math.max(5, W * 0.011);
  const colors = ['226,56,77', '255,214,120', '63,170,100', '255,236,170'];
  for (const x of [left / 2, right + (W - right) / 2]) {
    c.strokeStyle = 'rgba(30,15,10,0.7)';
    c.lineWidth = Math.max(1.5, r * 0.3);
    c.beginPath();
    const step = r * 7;
    c.moveTo(x, top - r * 2);
    for (let y = top; y <= bottom + r; y += step) c.quadraticCurveTo(x + (rnd() > 0.5 ? 1 : -1) * r * 1.2, y + step / 2, x, y + step);
    c.stroke();
    let i = 0;
    for (let y = top + step / 2; y < bottom; y += step) bulb(c, x, y, r, colors[i++ % colors.length], 2.6);
  }
}

// ------------------------------------------------------------------ snowy: night outdoors
function paintSnowyCell(c: Ctx, w: number, h: number, rnd: Rng) {
  const m = Math.min(w, h);
  c.fillStyle = vgrad(c, 0, h, [[0, '#1b2656'], [0.55, '#3c4d8c'], [1, '#8a9ad0']]);
  c.fillRect(0, 0, w, h);
  // stars
  for (let i = 0; i < 30; i++) {
    c.fillStyle = `rgba(255,248,225,${(0.4 + rnd() * 0.5).toFixed(2)})`;
    c.beginPath();
    c.arc(rnd() * w, rnd() * h * 0.45, m * (0.002 + rnd() * 0.004), 0, TAU);
    c.fill();
  }
  // moon, top right
  const mg = c.createRadialGradient(w * 0.86, h * 0.14, 0, w * 0.86, h * 0.14, m * 0.2);
  mg.addColorStop(0, 'rgba(255,246,210,0.45)');
  mg.addColorStop(1, 'rgba(255,246,210,0)');
  c.fillStyle = mg;
  c.beginPath();
  c.arc(w * 0.86, h * 0.14, m * 0.2, 0, TAU);
  c.fill();
  c.fillStyle = '#fff4cf';
  c.beginPath();
  c.arc(w * 0.86, h * 0.14, m * 0.06, 0, TAU);
  c.fill();

  // far hills with small pines
  c.fillStyle = '#b9c6ee';
  c.beginPath();
  c.moveTo(0, h * 0.56);
  c.bezierCurveTo(w * 0.25, h * 0.44, w * 0.45, h * 0.5, w * 0.62, h * 0.47);
  c.bezierCurveTo(w * 0.8, h * 0.44, w * 0.92, h * 0.52, w, h * 0.5);
  c.lineTo(w, h);
  c.lineTo(0, h);
  c.fill();
  for (let i = 0; i < 7; i++) {
    const x = w * (0.08 + i * 0.13 + rnd() * 0.04), base = h * (0.5 + rnd() * 0.05);
    pine(c, x, base - m * 0.1, base, m * 0.07, '#5a6fa8', '#4a5c90', true);
  }

  // cottage on the hill, between the two heads
  const hx = w * 0.5, hy = h * 0.49, hw = m * 0.16, hh = m * 0.1;
  c.fillStyle = '#7c4b3b';
  c.fillRect(hx - hw / 2, hy - hh, hw, hh);
  c.fillStyle = '#5b3a32'; // chimney
  c.fillRect(hx + hw * 0.2, hy - hh * 1.75, hw * 0.13, hh * 0.5);
  c.fillStyle = '#ffffff'; // snowy roof
  c.beginPath();
  c.moveTo(hx - hw * 0.62, hy - hh * 0.92);
  c.lineTo(hx, hy - hh * 1.75);
  c.lineTo(hx + hw * 0.62, hy - hh * 0.92);
  c.quadraticCurveTo(hx, hy - hh * 0.78, hx - hw * 0.62, hy - hh * 0.92);
  c.fill();
  bulb(c, hx - hw * 0.22, hy - hh * 0.5, hh * 0.18, '255,214,120', 4); // glowing windows
  bulb(c, hx + hw * 0.22, hy - hh * 0.5, hh * 0.18, '255,214,120', 4);
  c.fillStyle = '#4a2f27'; // door
  c.fillRect(hx - hw * 0.06, hy - hh * 0.55, hw * 0.12, hh * 0.55);

  // near snow and big snowy pines at the edges
  c.fillStyle = '#eef3ff';
  c.beginPath();
  c.moveTo(0, h * 0.7);
  c.bezierCurveTo(w * 0.3, h * 0.6, w * 0.7, h * 0.68, w, h * 0.62);
  c.lineTo(w, h);
  c.lineTo(0, h);
  c.fill();
  pine(c, w * 0.06, h * 0.18, h * 0.92, w * 0.22, '#2b4f63', '#3a2c2a', true);
  pine(c, w * 0.95, h * 0.24, h * 0.95, w * 0.2, '#2b4f63', '#3a2c2a', true);

  // falling snow over everything
  snowfall(c, rnd, w, h, 70, m);
  for (let i = 0; i < 5; i++) snowflake(c, rnd() * w, rnd() * h * 0.5, m * (0.015 + rnd() * 0.012), 'rgba(255,255,255,0.85)');
}

/** A cap of snow resting on the top edge of every photo. */
function snowCaps(c: Ctx, cells: Rect[], W: number, rnd: Rng) {
  for (const cell of cells) {
    const d = W * (W < 800 ? 0.028 : 0.02);
    c.fillStyle = '#ffffff';
    c.shadowColor = 'rgba(30,40,90,0.25)';
    c.shadowBlur = d * 0.6;
    c.shadowOffsetY = d * 0.2;
    c.beginPath();
    c.moveTo(cell.x - d * 0.3, cell.y + d * 0.2);
    let x = cell.x - d * 0.3;
    while (x < cell.x + cell.w + d * 0.3) {
      const step = d * (1.6 + rnd() * 1.4);
      c.quadraticCurveTo(x + step / 2, cell.y - d * (0.9 + rnd() * 0.5), x + step, cell.y + d * 0.1);
      x += step;
    }
    // a few drips hanging over the photo's top edge
    c.lineTo(cell.x + cell.w + d * 0.3, cell.y + d * 0.35);
    for (let k = 0; k < 6; k++) {
      const px = cell.x + cell.w - (k + 0.5) * (cell.w / 6);
      const drip = rnd() > 0.5 ? d * (0.6 + rnd() * 0.9) : d * 0.2;
      c.quadraticCurveTo(px + cell.w / 24, cell.y + d * 0.35 + drip, px, cell.y + d * 0.3);
    }
    c.lineTo(cell.x - d * 0.3, cell.y + d * 0.35);
    c.closePath();
    c.fill();
    c.shadowColor = 'transparent';
    c.shadowBlur = 0;
    c.shadowOffsetY = 0;
  }
}

// ------------------------------------------------------------------ the theme definitions
export const XMAS_THEMES = {
  jingle: {
    label: 'Jingle (cute)', strip: '#ffd3da', fg: '#c2405e', sub: 'rgba(194,64,94,0.65)', outline: 'rgba(255,255,255,0.9)',
    swatch: ['#ffd3da', '#8fd8b5'],
    footer: 'merry christmas',
    paintStrip: (c, W, H) => {
      c.save();
      c.rotate(-0.5);
      c.fillStyle = 'rgba(255,255,255,0.4)';
      const s = W * 0.045;
      for (let x = -H; x < W + H; x += s * 2.6) c.fillRect(x, -H, s, H * 3);
      c.restore();
    },
    paintCell: paintJingleCell,
    decorate: (c, g) => hollyCorners(c, g.cells, g.W),
  },
  cozy: {
    label: 'Cozy Christmas', strip: '#7d1d2a', fg: '#ffe6b8', sub: 'rgba(255,230,184,0.7)', outline: 'rgba(255,214,120,0.75)',
    swatch: ['#7d1d2a', '#2f6b45'],
    footer: 'merry christmas',
    paintStrip: (c, W, H, rnd) => {
      c.fillStyle = 'rgba(255,214,120,0.2)';
      for (let i = 0; i < 60; i++) star5(c, rnd() * W, rnd() * H, W * (0.004 + rnd() * 0.006));
    },
    paintCell: paintCozyCell,
    decorate: (c, g, rnd) => {
      sideLights(c, g.cells, g.W, rnd);
      hollyCorners(c, g.cells, g.W, '#2f7a4a', '#ff3b52');
    },
  },
  snowy: {
    label: 'Snowy night', strip: '#22305e', fg: '#f3f6ff', sub: 'rgba(243,246,255,0.7)', outline: 'rgba(255,255,255,0.6)',
    swatch: ['#22305e', '#eef3ff'],
    footer: 'merry christmas',
    paintStrip: (c, W, H, rnd) => {
      // keep the names and date readable: nothing behind the footer text
      const clear = (x: number, y: number) => y > H * 0.76 && Math.abs(x - W / 2) < W * 0.4;
      for (let i = 0; i < 26; i++) {
        const x = rnd() * W, y = rnd() * H, r = W * (0.012 + rnd() * 0.016);
        if (!clear(x, y)) snowflake(c, x, y, r, 'rgba(255,255,255,0.35)');
      }
      for (let i = 0; i < 120; i++) {
        const x = rnd() * W, y = rnd() * H, k = rnd();
        if (clear(x, y)) continue;
        c.fillStyle = `rgba(255,255,255,${(0.6 * (0.45 + k * 0.55)).toFixed(2)})`;
        c.beginPath();
        c.arc(x, y, W * (0.004 + k * 0.009), 0, TAU);
        c.fill();
      }
    },
    paintCell: paintSnowyCell,
    decorate: (c, g, rnd) => snowCaps(c, g.cells, g.W, rnd),
  },
} satisfies Record<string, ThemeDef>;
