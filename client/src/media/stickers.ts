import type { StickerKey } from '@together/shared';

// Original kawaii sticker set, drawn as inline SVG (100×100). Every device rasterises the same
// vectors, so the strip looks identical on both sides.
const O = '#5b4150'; // outline
/** Outline attributes. One helper so no element ever gets stroke-width twice (that is invalid XML and the image won't load). */
const ln = (w = 4.5) => `stroke="${O}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"`;
const face = (cx: number, cy: number, s = 1) => `
  <circle cx="${cx - 9 * s}" cy="${cy}" r="${3.2 * s}" fill="${O}"/>
  <circle cx="${cx + 9 * s}" cy="${cy}" r="${3.2 * s}" fill="${O}"/>
  <path d="M${cx - 4 * s} ${cy + 5 * s} q${4 * s} ${4 * s} ${8 * s} 0" fill="none" stroke="${O}" stroke-width="${3 * s}" stroke-linecap="round"/>
  <ellipse cx="${cx - 15 * s}" cy="${cy + 6 * s}" rx="${4.5 * s}" ry="${2.8 * s}" fill="#ff9fbd" opacity=".8"/>
  <ellipse cx="${cx + 15 * s}" cy="${cy + 6 * s}" rx="${4.5 * s}" ry="${2.8 * s}" fill="#ff9fbd" opacity=".8"/>`;
const HEART = 'M50 86 C22 68 8 50 13 33 C18 17 40 13 50 29 C60 13 82 17 87 33 C92 50 78 68 50 86Z';

const SVGS: Record<StickerKey, string> = {
  heart: `<path d="${HEART}" fill="#ff8fb1" ${ln()}/><ellipse cx="30" cy="34" rx="7" ry="4.5" fill="#fff" opacity=".85" transform="rotate(-30 30 34)"/>`,
  hearts: `<g transform="translate(-8 6) scale(.62)"><path d="${HEART}" fill="#ff6f9a" ${ln(7)}/></g>
    <g transform="translate(40 -4) scale(.55) rotate(14 50 50)"><path d="${HEART}" fill="#ffc2d4" ${ln(7.5)}/></g>`,
  star: `<path d="M50 10 L61 36 L89 38 L67 56 L74 84 L50 69 L26 84 L33 56 L11 38 L39 36Z" fill="#ffd65c" ${ln()}/>${face(50, 52, 0.8)}`,
  sparkle: `<path d="M42 10 Q46 40 74 46 Q46 52 42 84 Q38 52 10 46 Q38 40 42 10Z" fill="#fff0a3" ${ln()}/>
    <path d="M78 10 Q80 22 90 24 Q80 26 78 38 Q76 26 66 24 Q76 22 78 10Z" fill="#ffd2e1" ${ln(3.5)}/>`,
  cloud: `<path d="M24 72 C10 72 8 52 22 50 C20 34 40 28 48 40 C54 26 78 28 78 46 C92 46 94 72 78 72Z" fill="#fff" ${ln()}/>${face(50, 56, 0.75)}`,
  bow: `<path d="M50 48 C36 30 14 26 14 46 C14 64 36 62 50 52Z" fill="#ffa3c0" ${ln()}/>
    <path d="M50 48 C64 30 86 26 86 46 C86 64 64 62 50 52Z" fill="#ffa3c0" ${ln()}/>
    <path d="M46 54 L36 84 L46 78 L50 86 L52 56Z" fill="#ff86aa" ${ln()}/>
    <path d="M54 54 L64 84 L54 78 L50 86 L48 56Z" fill="#ff86aa" ${ln()}/>
    <rect x="42" y="40" width="16" height="16" rx="6" fill="#ff86aa" ${ln()}/>`,
  cherry: `<path d="M34 62 Q44 30 66 14 M66 14 Q64 40 70 60" fill="none" stroke="#5c9a4a" stroke-width="5" stroke-linecap="round"/>
    <path d="M66 14 Q78 10 84 20 Q74 26 66 14Z" fill="#8fd17a" ${ln(3.5)}/>
    <circle cx="32" cy="70" r="17" fill="#ff5a7a" ${ln()}/><circle cx="70" cy="68" r="17" fill="#ff5a7a" ${ln()}/>
    <circle cx="26" cy="64" r="4" fill="#fff" opacity=".8"/><circle cx="64" cy="62" r="4" fill="#fff" opacity=".8"/>`,
  strawberry: `<path d="M50 90 C24 76 16 50 24 38 C34 26 66 26 76 38 C84 50 76 76 50 90Z" fill="#ff6b8a" ${ln()}/>
    <path d="M30 32 L38 18 L46 28 L54 16 L60 28 L70 20 L72 34 Q50 42 30 32Z" fill="#7fcf6e" ${ln(3.5)}/>
    ${[[38, 48], [56, 46], [46, 60], [64, 60], [36, 66], [52, 74]].map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="2.4" ry="3.4" fill="#ffe9a8"/>`).join('')}`,
  flower: `${[0, 72, 144, 216, 288].map((a) => `<ellipse cx="50" cy="26" rx="15" ry="20" fill="#ffd7e5" ${ln()} transform="rotate(${a} 50 50)"/>`).join('')}
    <circle cx="50" cy="50" r="14" fill="#ffd65c" ${ln()}/>`,
  smiley: `<circle cx="50" cy="50" r="38" fill="#ffe27a" ${ln()}/>${face(50, 50, 1.1)}`,
  cat: `<path d="M18 40 L22 12 L42 28 L58 28 L78 12 L82 40 C88 64 72 84 50 84 C28 84 12 64 18 40Z" fill="#fff4e4" ${ln()}/>
    <path d="M24 20 L28 32 L36 28Z M76 20 L72 32 L64 28Z" fill="#ffb3c8"/>${face(50, 56, 0.9)}
    <path d="M14 58 L28 56 M14 66 L28 62 M86 58 L72 56 M86 66 L72 62" stroke="${O}" stroke-width="2.5" stroke-linecap="round"/>`,
  bunny: `<ellipse cx="36" cy="26" rx="9" ry="22" fill="#fff" ${ln()}/><ellipse cx="64" cy="26" rx="9" ry="22" fill="#fff" ${ln()}/>
    <ellipse cx="36" cy="27" rx="3.5" ry="13" fill="#ffc2d4"/><ellipse cx="64" cy="27" rx="3.5" ry="13" fill="#ffc2d4"/>
    <ellipse cx="50" cy="62" rx="32" ry="26" fill="#fff" ${ln()}/>${face(50, 62, 0.9)}`,
  plane: `<path d="M10 48 L90 14 L66 86 L48 60Z" fill="#cfe6ff" ${ln()}/><path d="M48 60 L90 14 L40 52Z" fill="#9fcbff" ${ln()}/>
    <path d="M48 60 L44 80 L56 68" fill="#9fcbff" ${ln()}/>`,
  letter: `<rect x="10" y="24" width="80" height="54" rx="8" fill="#fff8ef" ${ln()}/>
    <path d="M12 28 L50 58 L88 28" fill="none" ${ln()}/>
    <path d="M50 70 C42 64 38 58 40 54 C42 49 48 49 50 54 C52 49 58 49 60 54 C62 58 58 64 50 70Z" fill="#ff6f9a" stroke="${O}" stroke-width="3"/>`,
  note: `<path d="M38 72 L38 22 L80 14 L80 64" fill="none" stroke="${O}" stroke-width="6" stroke-linejoin="round"/>
    <ellipse cx="29" cy="74" rx="13" ry="10" fill="#b79cff" ${ln()}/><ellipse cx="71" cy="66" rx="13" ry="10" fill="#7cb7ff" ${ln()}/>
    <path d="M38 22 L80 14 L80 26 L38 34Z" fill="#5b4150"/>`,
  crown: `<path d="M14 74 L18 30 L36 50 L50 22 L64 50 L82 30 L86 74Z" fill="#ffd65c" ${ln()}/>
    <rect x="14" y="72" width="72" height="12" rx="4" fill="#ffc23d" ${ln()}/>
    <circle cx="50" cy="58" r="6" fill="#ff8fb1"/><circle cx="31" cy="62" r="4.5" fill="#7cb7ff"/><circle cx="69" cy="62" r="4.5" fill="#6fd3a8"/>`,
  moon: `<path d="M60 12 C34 14 18 36 22 60 C26 82 52 94 74 82 C52 80 38 62 42 42 C44 28 52 18 60 12Z" fill="#fff0a3" ${ln()}/>
    <circle cx="38" cy="54" r="3" fill="${O}"/><path d="M40 64 q4 3 8 0" fill="none" stroke="${O}" stroke-width="3" stroke-linecap="round"/>
    <ellipse cx="32" cy="62" rx="4" ry="2.5" fill="#ff9fbd" opacity=".8"/>`,
  rainbow: `<path d="M12 72 A38 38 0 0 1 88 72" fill="none" stroke="#ff9fbd" stroke-width="10"/>
    <path d="M22 72 A28 28 0 0 1 78 72" fill="none" stroke="#ffd65c" stroke-width="10"/>
    <path d="M32 72 A18 18 0 0 1 68 72" fill="none" stroke="#7cb7ff" stroke-width="10"/>
    <path d="M6 80 C0 80 0 68 8 68 C10 60 22 60 24 68 C30 68 30 80 24 80Z" fill="#fff" ${ln(3.5)}/>
    <path d="M76 80 C70 80 70 68 78 68 C80 60 92 60 94 68 C100 68 100 80 94 80Z" fill="#fff" ${ln(3.5)}/>`,

  // ---- christmas
  'santa-hat': `<path d="M16 74 C22 44 40 20 64 18 C78 18 86 30 84 46 C80 38 72 34 66 40 C70 52 72 64 74 74Z" fill="#ff5a6e" ${ln()}/>
    <circle cx="84" cy="50" r="10" fill="#fff" ${ln()}/>
    <rect x="10" y="68" width="72" height="18" rx="9" fill="#fff" ${ln()}/>
    <path d="M40 30 Q50 26 58 28" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" opacity=".6"/>`,
  'xmas-tree': `<path d="M50 14 L74 44 L64 44 L82 66 L70 66 L88 86 L12 86 L30 66 L18 66 L36 44 L26 44Z" fill="#7fd1a4" ${ln()}/>
    <rect x="43" y="86" width="14" height="10" rx="2" fill="#c79a7c" ${ln(3.5)}/>
    <path d="M50 4 L53 11 L60 11 L55 15 L57 22 L50 18 L43 22 L45 15 L40 11 L47 11Z" fill="#ffd65c" ${ln(3)}/>
    <circle cx="44" cy="40" r="4" fill="#ff8fb1"/><circle cx="58" cy="56" r="4" fill="#ffd65c"/>
    <circle cx="36" cy="62" r="4" fill="#7cb7ff"/><circle cx="66" cy="76" r="4" fill="#ff8fb1"/><circle cx="40" cy="78" r="4" fill="#ffd65c"/>`,
  gift: `<rect x="16" y="42" width="68" height="46" rx="6" fill="#ff8fb1" ${ln()}/>
    <rect x="10" y="30" width="80" height="16" rx="5" fill="#ffa3c0" ${ln()}/>
    <rect x="44" y="30" width="12" height="58" fill="#ffd65c" ${ln(3.5)}/>
    <path d="M50 30 C40 14 22 16 28 26 C32 32 44 32 50 30Z M50 30 C60 14 78 16 72 26 C68 32 56 32 50 30Z" fill="#ffd65c" ${ln(3.5)}/>`,
  'candy-cane': `<path d="M38 90 L38 34 A16 16 0 0 1 70 34 L70 42" fill="none" stroke="${O}" stroke-width="18" stroke-linecap="round"/>
    <path d="M38 90 L38 34 A16 16 0 0 1 70 34 L70 42" fill="none" stroke="#fff" stroke-width="10" stroke-linecap="round"/>
    <path d="M38 90 L38 34 A16 16 0 0 1 70 34 L70 42" fill="none" stroke="#ff5a6e" stroke-width="10" stroke-dasharray="7 8"/>`,
  snowman: `<circle cx="50" cy="68" r="24" fill="#fff" ${ln()}/><circle cx="50" cy="34" r="18" fill="#fff" ${ln()}/>
    <circle cx="44" cy="31" r="2.6" fill="${O}"/><circle cx="56" cy="31" r="2.6" fill="${O}"/>
    <path d="M50 35 L62 38 L50 40Z" fill="#ffa25c"/>
    <path d="M32 48 Q50 56 68 48 L66 56 Q50 62 34 56Z" fill="#ff5a6e" ${ln(3.5)}/>
    <path d="M60 54 L66 72 L58 70Z" fill="#ff5a6e" ${ln(3)}/>
    <circle cx="50" cy="66" r="3" fill="${O}"/><circle cx="50" cy="78" r="3" fill="${O}"/>
    <ellipse cx="38" cy="38" rx="3.5" ry="2.2" fill="#ff9fbd" opacity=".8"/><ellipse cx="62" cy="38" rx="3.5" ry="2.2" fill="#ff9fbd" opacity=".8"/>`,
  snowflake: `${[0, 60, 120].map((a) => `<g transform="rotate(${a} 50 50)">
      <path d="M50 10 L50 90 M50 22 L42 14 M50 22 L58 14 M50 78 L42 86 M50 78 L58 86" fill="none" stroke="${O}" stroke-width="10" stroke-linecap="round"/>
      <path d="M50 10 L50 90 M50 22 L42 14 M50 22 L58 14 M50 78 L42 86 M50 78 L58 86" fill="none" stroke="#bfe0ff" stroke-width="5" stroke-linecap="round"/></g>`).join('')}
    <circle cx="50" cy="50" r="8" fill="#fff" ${ln(3.5)}/>`,
  gingerbread: `<path d="M50 10 C62 10 68 20 66 30 C64 36 60 38 60 40 L82 44 C90 46 90 58 82 58 L66 56 L72 84 C74 94 62 96 58 88 L50 72 L42 88 C38 96 26 94 28 84 L34 56 L18 58 C10 58 10 46 18 44 L40 40 C40 38 36 36 34 30 C32 20 38 10 50 10Z" fill="#d99566" ${ln()}/>
    <circle cx="44" cy="24" r="2.6" fill="${O}"/><circle cx="56" cy="24" r="2.6" fill="${O}"/>
    <path d="M45 31 q5 4 10 0" fill="none" stroke="${O}" stroke-width="2.6" stroke-linecap="round"/>
    <circle cx="50" cy="48" r="3.5" fill="#ff5a6e"/><circle cx="50" cy="60" r="3.5" fill="#7fd1a4"/>
    <path d="M18 51 q3 -3 6 0 M76 51 q3 -3 6 0" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/>`,
  mitten: `<path d="M30 72 L26 36 C24 18 50 12 56 28 L60 42 L66 34 C72 28 82 34 78 44 L66 72Z" fill="#7cb7ff" ${ln()}/>
    <rect x="26" y="68" width="44" height="20" rx="6" fill="#fff" ${ln()}/>
    <path d="M34 46 L38 50 L42 46 M44 54 L48 58 L52 54" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`,
};

const RES = 320; // rasterise size; drawn smaller or a little larger without visible blur
export const stickerSrc = (k: StickerKey) =>
  'data:image/svg+xml;charset=utf-8,' +
  encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="${RES}" height="${RES}">${SVGS[k]}</svg>`);

const cache = new Map<StickerKey, HTMLImageElement>();
const loading = new Map<StickerKey, Promise<HTMLImageElement>>();

export function loadSticker(k: StickerKey): Promise<HTMLImageElement> {
  const ready = cache.get(k);
  if (ready) return Promise.resolve(ready);
  let p = loading.get(k);
  if (!p) {
    p = new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => {
        cache.set(k, img);
        res(img);
      };
      img.onerror = rej;
      img.src = stickerSrc(k);
    });
    loading.set(k, p);
  }
  return p;
}
/** Synchronous access for drawing; null until loaded. */
export const stickerImage = (k: StickerKey) => cache.get(k) ?? null;
export const loadStickers = (keys: Iterable<StickerKey>) => Promise.all([...keys].map(loadSticker));
