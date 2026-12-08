// Wire protocol shared by the Cloudflare room server and the browser client.
// Dependency-free so both sides import the TypeScript source directly.

// ---------------------------------------------------------------- scenes
// The server owns the scene; both clients render whatever it says.
export const SCENES = [
  'LOBBY', // waiting for the second person
  'NAMES', // each person sets a name + colour
  'LAYOUT', // strip shape
  'THEME', // strip look + custom colours
  'BOOTH', // live "together" view + synchronised shots
  'PICK', // choose which shots go in the strip
  'FILTER', // strip-wide filter
  'DECORATE', // stickers, crayon, text (shared live)
  'DONE', // download / share
] as const;
export type Scene = (typeof SCENES)[number];

// ---------------------------------------------------------------- layouts
export const LAYOUTS = ['vertical', 'grid', 'duo', 'polaroid'] as const;
export type Layout = (typeof LAYOUTS)[number];
export const LAYOUT_INFO: Record<Layout, { slots: number; label: string; hint: string }> = {
  vertical: { slots: 4, label: 'Classic strip', hint: '4 photos, 1 × 4' },
  grid: { slots: 4, label: 'Four-cut grid', hint: '4 photos, 2 × 2' },
  duo: { slots: 2, label: 'Duo', hint: '2 big photos' },
  polaroid: { slots: 1, label: 'Polaroid', hint: '1 photo' },
};
/** Extra shots beyond the strip's slots, so picking the best ones is a real choice. */
export const SHOT_SPARES = 2;
export const slotsFor = (layout: Layout) => LAYOUT_INFO[layout].slots;
export const shotsFor = (layout: Layout) => slotsFor(layout) + SHOT_SPARES;

// ---------------------------------------------------------------- booth timing
export const SHOT_DELAYS = [3, 5, 10] as const;
/** From the plan being sent to the first countdown starting (time to read the first prompt). */
export const SHOT_LEAD_MS = 2200;
/** Between a shot firing and the next countdown starting (flash + next prompt). */
export const SHOT_GAP_MS = 2400;
/** How long the server waits for late photos after the last shot before moving on anyway. */
export const SHOT_GRACE_MS = 15000;

export type ShotPlan = {
  run: number;
  t0: number; // server ms when shot 0's countdown starts
  delay: number; // seconds each countdown lasts
  gap: number; // ms between a shot and the next countdown
  shots: number; // captures in this plan (1 when redoing a single shot)
  prompts: string[];
  take: number; // bumps on every shoot, including single-shot retakes
  only?: number; // set when redoing one shot: the shot index that capture 0 replaces
};
/** The shot index that capture `i` of a plan fills. */
export const shotIndex = (p: ShotPlan, i: number) => p.only ?? i;
/** A retake in progress: where Back returns to, and which shot is redone (null = all). */
export type Retake = { from: Scene; shot: number | null };
export const countdownStart = (p: ShotPlan, i: number) => p.t0 + i * (p.delay * 1000 + p.gap);
export const fireAt = (p: ShotPlan, i: number) => countdownStart(p, i) + p.delay * 1000;

// ---------------------------------------------------------------- people
export const PLAYER_COLORS = ['pink', 'blue', 'mint', 'lilac', 'peach', 'butter'] as const;
export type PlayerColor = (typeof PLAYER_COLORS)[number];
export const PLAYER_COLOR_HEX: Record<PlayerColor, string> = {
  pink: '#ff8fb1',
  blue: '#7cb7ff',
  mint: '#6fd3a8',
  lilac: '#b79cff',
  peach: '#ffad7a',
  butter: '#f5c94c',
};
export const NAME_MAX = 16;
export const ROOM_CAPACITY = 2;

export type Player = {
  id: string;
  name: string;
  color: PlayerColor;
  connected: boolean;
  ready: boolean;
  tz: string;
};

// ---------------------------------------------------------------- room codes
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I/L
export const ROOM_CODE_LEN = 6;
export const isRoomCode = (s: string) =>
  s.length === ROOM_CODE_LEN && [...s].every((c) => ROOM_CODE_ALPHABET.includes(c));
export function makeRoomCode(rand: () => number = Math.random): string {
  let s = '';
  for (let i = 0; i < ROOM_CODE_LEN; i++) s += ROOM_CODE_ALPHABET[Math.floor(rand() * ROOM_CODE_ALPHABET.length)];
  return s;
}

// ---------------------------------------------------------------- themes + filters
export const THEMES = ['strawberry', 'sky', 'matcha', 'butter', 'lilac', 'peach', 'night', 'film', 'jingle', 'cozy', 'snowy'] as const;
export type ThemeKey = (typeof THEMES)[number];

export type FilterOp =
  | ['grayscale', number]
  | ['sepia', number]
  | ['saturate', number]
  | ['hue', number] // degrees
  | ['contrast', number]
  | ['brightness', number];
export const FILTERS = {
  none: { label: 'Original', ops: [] as FilterOp[], grain: 0 },
  soft: { label: 'Soft', ops: [['contrast', 0.94], ['brightness', 1.06], ['saturate', 1.08]] as FilterOp[], grain: 0.04 },
  peach: { label: 'Peach', ops: [['sepia', 0.22], ['saturate', 1.25], ['hue', -10], ['brightness', 1.05]] as FilterOp[], grain: 0.03 },
  cool: { label: 'Cool', ops: [['saturate', 1.12], ['hue', 14], ['contrast', 1.04], ['brightness', 1.03]] as FilterOp[], grain: 0 },
  film: { label: 'Film', ops: [['contrast', 0.9], ['saturate', 0.85], ['brightness', 1.07], ['sepia', 0.18]] as FilterOp[], grain: 0.22 },
  retro: { label: 'Retro', ops: [['sepia', 0.5], ['contrast', 1.05], ['saturate', 1.35], ['hue', -10]] as FilterOp[], grain: 0.12 },
  mono: { label: 'Mono', ops: [['grayscale', 1], ['contrast', 1.08]] as FilterOp[], grain: 0.08 },
} satisfies Record<string, { label: string; ops: FilterOp[]; grain: number }>;
export type FilterKey = keyof typeof FILTERS;
export const FILTER_KEYS = Object.keys(FILTERS) as FilterKey[];

// ---------------------------------------------------------------- decorations
export const STICKERS = [
  'heart', 'hearts', 'star', 'sparkle', 'cloud', 'bow', 'cherry', 'strawberry', 'flower',
  'smiley', 'cat', 'bunny', 'plane', 'letter', 'note', 'crown', 'moon', 'rainbow',
  'santa-hat', 'xmas-tree', 'gift', 'candy-cane', 'snowman', 'snowflake', 'gingerbread', 'mitten',
] as const;
export type StickerKey = (typeof STICKERS)[number];
export const DECO_FONTS = ['cute', 'hand', 'clean'] as const;
export type DecoFont = (typeof DECO_FONTS)[number];
/** Cursor anchor keys: `data-cur` names or structural paths like `div0>div1>button2`. */
export const CURSOR_KEY_MAX = 120;
export const CURSOR_KEY_RE = /^[a-z0-9:>._-]*$/i;
/** The server drops plain cursor moves closer together than this (clicks always pass). */
export const CURSOR_MIN_GAP_MS = 25;

export const DECO_LIMITS = { stickers: 40, strokes: 200, points: 800, texts: 20, textLen: 40 };

// All positions/sizes are fractions of the strip (x of width, y of height, sizes of width)
// so every device draws the same thing at any resolution.
export type Sticker = { id: string; type: 'sticker'; k: StickerKey; x: number; y: number; s: number; r: number };
export type Stroke = { id: string; type: 'stroke'; color: string; w: number; erase: boolean; pts: number[] };
export type TextItem = {
  id: string; type: 'text'; text: string; x: number; y: number; s: number; r: number; font: DecoFont; color: string;
};
export type DecoItem = Sticker | Stroke | TextItem;
export type DecoPatch = Partial<Pick<Sticker, 'x' | 'y' | 's' | 'r'>> & { toFront?: boolean };
export type DecoOp =
  | { op: 'add'; item: DecoItem }
  | { op: 'update'; id: string; patch: DecoPatch }
  | { op: 'remove'; id: string }
  | { op: 'clear' };

// ---------------------------------------------------------------- room state
export type RoomState = {
  code: string;
  scene: Scene;
  players: Player[]; // index 0 stands on the left, index 1 on the right
  layout: Layout;
  theme: ThemeKey;
  custom: { bg: string | null; fg: string | null };
  delay: number;
  shoot: ShotPlan | null; // set while the booth is shooting (and kept for the run number)
  run: number; // bumps every time a new shoot starts; photos belong to a run
  got: boolean[][]; // [playerIndex][shot] — server holds that photo
  strip: (number | null)[]; // slot -> shot index
  filter: FilterKey;
  shotAt: number | null; // server ms of the first shot (footer date)
  retake: Retake | null; // set in BOOTH after Retake, until that shoot finishes or Back is pressed
};

// ---------------------------------------------------------------- messages
export type ClientMsg =
  | { t: 'hello'; session: string; tz: string; name?: string; color?: PlayerColor }
  | { t: 'ping'; t0: number }
  | { t: 'profile'; name: string; color: PlayerColor }
  | { t: 'next' }
  | { t: 'back' }
  | { t: 'layout'; layout: Layout }
  | { t: 'theme'; theme: ThemeKey }
  | { t: 'custom'; bg: string | null; fg: string | null }
  | { t: 'delay'; delay: number }
  | { t: 'ready'; on: boolean }
  | { t: 'slot'; slot: number; shot: number | null }
  | { t: 'filter'; filter: FilterKey }
  | { t: 'deco'; op: DecoOp }
  // Live pointer. `a` names the element it is over (see client/src/cursors.ts); x/y are fractions
  // of that element, mx/my fractions of <main> as a fallback. a === '' hides it. c = a click/tap.
  | { t: 'cursor'; a: string; x: number; y: number; mx: number; my: number; c?: boolean }
  | { t: 'retake'; shot?: number };

export type ErrorCode = 'full' | 'bad' | 'limit';
export type ServerMsg =
  | { t: 'welcome'; you: string; now: number }
  | { t: 'state'; state: RoomState }
  | { t: 'pong'; t0: number; now: number }
  | { t: 'deco'; items: DecoItem[] } // full replace
  | { t: 'decoOp'; op: DecoOp }
  | { t: 'cursor'; from: string; a: string; x: number; y: number; mx: number; my: number; c?: boolean }
  | { t: 'need'; shot: number } // please resend your photo for this shot
  | { t: 'error'; code: ErrorCode; message: string };

// ---------------------------------------------------------------- binary frames
// Preview: [BIN.PREVIEW, flags, player, id, t0, t1, t2, t3, ...jpeg]
//          id = frame counter (0..255); t = capture time on the server clock, ms, uint32 little-endian
// Ack:     [BIN.PREVIEW_ACK, id] the receiver confirms a preview; the server passes it back to the
//          sender, who stops sending while confirmations come back slower than usual (so frames never
//          queue up anywhere on the way, which is what makes a live picture fall behind)
// Photo:   [BIN.PHOTO, flags, shot, chunkIndex, chunkCount, player, ...jpeg bytes of that chunk]
// The client sends player = 0xff; the server stamps the sender's index before relaying.
export const BIN = { PREVIEW: 1, PHOTO: 2, PREVIEW_ACK: 3 } as const;
export const PREVIEW_HEADER = 8;
export const PHOTO_HEADER = 6;
/** The frame is "packed": left half colour, right half the person mask (greyscale). */
export const FLAG_MASK = 1;

/** Live preview: small and lossy. `long` = longest side of the colour half. */
export const PREVIEW = { long: 320, fps: 12, quality: 0.6 };
/** Real photos: what the strip is built from. Chunked to stay far below WebSocket message limits. */
export const PHOTO = { long: 1280, quality: 0.9, chunk: 192 * 1024 };
