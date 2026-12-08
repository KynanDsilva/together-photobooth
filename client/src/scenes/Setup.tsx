import { useEffect, useState } from 'react';
import {
  LAYOUTS, LAYOUT_INFO, NAME_MAX, PLAYER_COLORS, PLAYER_COLOR_HEX, THEMES, makeRoomCode, type Layout, type PlayerColor,
} from '@together/shared';
import { useStrip } from '../hooks';
import { unlockAudio } from '../media/sound';
import { THEME_DEFS } from '../media/themes';
import { inviteLink, joinRoom, rememberProfile, savedColor, savedName, send } from '../session';
import { toast, useMyIndex, usePartner, useStore } from '../store';
import { Bottom, CanvasHost, SceneHead } from '../ui/common';

// ------------------------------------------------------------ home (no room yet)
export function Home() {
  const [code, setCode] = useState('');
  return (
    <div className="scene">
      <div className="hero">
        <h1>together<span className="h">♡</span><br />booth</h1>
        <p>A photo booth for two people in two places. You’re cut out and put side by side, photographed in the same second.</p>
      </div>
      <div className="home-cards">
        <button className="btn wide" onClick={() => { unlockAudio(); joinRoom(makeRoomCode()); }}>
          Start a booth ♡
        </button>
        <form
          className="card"
          onSubmit={(e) => {
            e.preventDefault();
            unlockAudio();
            if (!joinRoom(code)) toast('Codes are 6 letters/numbers, like K7MP2Q');
          }}
        >
          <div className="muted" style={{ textAlign: 'center', marginBottom: 10 }}>Got a code from your person?</div>
          <input
            className="code-input"
            value={code}
            maxLength={6}
            placeholder="CODE"
            autoCapitalize="characters"
            autoComplete="off"
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            aria-label="Booth code"
          />
          <button className="btn blue wide" style={{ marginTop: 12 }} disabled={code.length !== 6}>Join</button>
        </form>
      </div>
      <div className="how">
        <div><b>📷</b>Both open the booth on your own phone or laptop</div>
        <div><b>✂️</b>You’re cut out and put on one background</div>
        <div><b>🎞️</b>Pose together and keep the strip</div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------ lobby
export function Lobby() {
  const code = useStore((s) => s.code)!;
  const link = inviteLink(code);
  const share = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ title: 'together booth', text: 'Come into my photo booth ♡', url: link });
        return;
      } catch {
        /* cancelled: fall through to copy */
      }
    }
    await navigator.clipboard?.writeText(link);
    toast('Invite link copied ♡');
  };
  return (
    <div className="scene center">
      <SceneHead scene="LOBBY" title="Your booth is open" sub="Send this to your person. The booth starts as soon as they join." />
      <div className="card center" style={{ width: '100%', maxWidth: 420 }}>
        <div className="muted">booth code</div>
        <div className="big-code">{code}</div>
        <button className="btn wide" onClick={share}>Send invite link</button>
        <div className="waiting-hearts" style={{ marginTop: 22 }} aria-hidden>♡ ♡ ♡</div>
        <div className="muted">waiting for your person…</div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------ names
export function Names() {
  const room = useStore((s) => s.room)!;
  const meIdx = useMyIndex();
  const me = room.players[meIdx];
  const partner = usePartner();
  const [name, setName] = useState(me?.name || savedName());
  const [color, setColor] = useState<PlayerColor>(me?.color ?? savedColor() ?? 'pink');

  // Push edits to the room (debounced) so the other person sees the name appear as it's typed.
  useEffect(() => {
    const t = setTimeout(() => {
      const n = name.trim();
      if (n && (n !== me?.name || color !== me?.color)) {
        send({ t: 'profile', name: n, color });
        rememberProfile(n, color);
      }
    }, 350);
    return () => clearTimeout(t);
  }, [name, color, me?.name, me?.color]);

  const bothNamed = room.players.length === 2 && room.players.every((p) => p.name);
  return (
    <div className="scene">
      <SceneHead scene="NAMES" title="Who’s in the booth?" sub="Your names go on the bottom of the strip." />
      <div className="card" style={{ maxWidth: 480, margin: '0 auto' }}>
        <label className="muted" htmlFor="nm">Your name</label>
        <input
          id="nm"
          className="name-input"
          value={name}
          maxLength={NAME_MAX}
          placeholder="e.g. Ana"
          onChange={(e) => setName(e.target.value)}
          style={{ margin: '6px 0 14px' }}
        />
        <div className="muted" style={{ marginBottom: 8 }}>Your colour</div>
        <div className="swatches">
          {PLAYER_COLORS.map((c) => (
            <button
              key={c}
              className={`swatch ${c === color ? 'on' : ''}`}
              style={{ background: PLAYER_COLOR_HEX[c] }}
              aria-label={c}
              onClick={() => setColor(c)}
            />
          ))}
        </div>
        <div className="pair">
          <div className="who" style={{ borderBottom: `4px solid ${PLAYER_COLOR_HEX[color]}` }}>
            <div className="muted">you</div>
            <div className="name">{name.trim() || '…'}</div>
          </div>
          <div style={{ fontSize: 26, color: 'var(--pink-deep)' }}>♡</div>
          <div className="who" style={{ borderBottom: `4px solid ${partner ? PLAYER_COLOR_HEX[partner.color] : 'var(--line)'}` }}>
            <div className="muted">them</div>
            <div className="name">{partner?.name || 'typing…'}</div>
          </div>
        </div>
      </div>
      <Bottom>
        <button className="btn" disabled={!bothNamed} onClick={() => send({ t: 'next' })}>
          {bothNamed ? 'Next: pick a layout' : 'Waiting for both names…'}
        </button>
      </Bottom>
    </div>
  );
}

// ------------------------------------------------------------ layout
function MiniLayout({ layout }: { layout: Layout }) {
  const shapes: Record<Layout, { cols: number; rows: number; w: number; h: number }> = {
    vertical: { cols: 1, rows: 4, w: 26, h: 15 },
    grid: { cols: 2, rows: 2, w: 24, h: 32 },
    duo: { cols: 1, rows: 2, w: 50, h: 30 },
    polaroid: { cols: 1, rows: 1, w: 54, h: 54 },
  };
  const s = shapes[layout];
  return (
    <div className="mini" style={{ gridTemplateColumns: `repeat(${s.cols}, ${s.w}px)` }}>
      {Array.from({ length: s.cols * s.rows }, (_, i) => <i key={i} style={{ width: s.w, height: s.h }} />)}
      <i style={{ gridColumn: `1 / span ${s.cols}`, height: 10, background: 'transparent' }} />
    </div>
  );
}

export function LayoutPick() {
  const room = useStore((s) => s.room)!;
  return (
    <div className="scene">
      <SceneHead scene="LAYOUT" title="Pick a layout" sub="Either of you can choose. You both see the same thing." />
      <div className="grid-opts">
        {LAYOUTS.map((l) => (
          <button key={l} className={`opt ${room.layout === l ? 'on' : ''}`} data-cur={`layout:${l}`} onClick={() => send({ t: 'layout', layout: l })}>
            <MiniLayout layout={l} />
            <span className="t">{LAYOUT_INFO[l].label}</span>
            <span className="muted">{LAYOUT_INFO[l].hint}</span>
          </button>
        ))}
      </div>
      <Bottom>
        <button className="btn ghost" onClick={() => send({ t: 'back' })}>Back</button>
        <button className="btn" onClick={() => send({ t: 'next' })}>Next: theme</button>
      </Bottom>
    </div>
  );
}

// ------------------------------------------------------------ theme
export function ThemePick() {
  const room = useStore((s) => s.room)!;
  const strip = useStrip(room, { withPhotos: false });
  const t = THEME_DEFS[room.theme];
  const bg = room.custom.bg ?? t.strip, fg = room.custom.fg ?? t.fg;
  return (
    <div className="scene">
      <SceneHead scene="THEME" title="Choose your theme" sub="It sets the background you’ll both stand on, and the strip around it." />
      <div className="theme-wrap">
        <div className="strip-preview">
          <div className={`strip-box ${room.layout}`} style={{ width: '100%' }} data-cur="strip">
            <CanvasHost canvas={strip} />
          </div>
        </div>
        <div className="card" style={{ display: 'grid', gap: 16 }}>
          <div className="theme-list">
            {THEMES.map((k) => (
              <button key={k} className={`theme-opt ${room.theme === k ? 'on' : ''}`} data-cur={`theme:${k}`} onClick={() => send({ t: 'theme', theme: k })}>
                <div className="sw" style={{ background: `linear-gradient(135deg, ${THEME_DEFS[k].swatch[0]} 50%, ${THEME_DEFS[k].swatch[1]} 50%)` }} />
                {THEME_DEFS[k].label}
              </button>
            ))}
          </div>
          <div>
            <div className="muted" style={{ marginBottom: 8 }}>Make it yours</div>
            <div className="color-row">
              <label>
                <input type="color" value={bg} onChange={(e) => send({ t: 'custom', bg: e.target.value, fg: room.custom.fg })} />
                strip
              </label>
              <label>
                <input type="color" value={fg} onChange={(e) => send({ t: 'custom', bg: room.custom.bg, fg: e.target.value })} />
                text
              </label>
              {(room.custom.bg || room.custom.fg) && (
                <button className="btn ghost small" onClick={() => send({ t: 'custom', bg: null, fg: null })}>Reset colours</button>
              )}
            </div>
          </div>
        </div>
      </div>
      <Bottom>
        <button className="btn ghost" onClick={() => send({ t: 'back' })}>Back</button>
        <button className="btn" onClick={() => send({ t: 'next' })}>Into the booth 📸</button>
      </Bottom>
    </div>
  );
}
