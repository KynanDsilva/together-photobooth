import { useEffect, useRef, useState, type ReactNode } from 'react';
import { PLAYER_COLOR_HEX, SCENES, type Scene } from '@together/shared';
import { isMuted, setMuted, unlockAudio } from '../media/sound';
import { inviteLink, leaveRoom } from '../session';
import { toast, useMyIndex, usePartner, useStore } from '../store';

/** Mounts an existing canvas element (rendered off-screen) into the page. */
export function CanvasHost({ canvas, className }: { canvas: HTMLCanvasElement | null; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ref.current && canvas) ref.current.replaceChildren(canvas);
  }, [canvas]);
  return (
    <div ref={ref} className={`canvas-host ${className ?? ''}`}>
      {!canvas && <div className="full-center" style={{ minHeight: 160 }}><div className="spinner" /></div>}
    </div>
  );
}

const STEP_SCENES: Scene[] = SCENES.filter((s) => s !== 'LOBBY');
export function SceneHead({ scene, title, sub }: { scene: Scene; title: ReactNode; sub?: ReactNode }) {
  const at = STEP_SCENES.indexOf(scene);
  return (
    <div className="scene-head">
      {at >= 0 && (
        <div className="steps" aria-label={`Step ${at + 1} of ${STEP_SCENES.length}`}>
          {STEP_SCENES.map((s, i) => <i key={s} className={i === at ? 'on' : ''} />)}
        </div>
      )}
      <h2>{title}</h2>
      {sub && <p>{sub}</p>}
    </div>
  );
}

export function Bottom({ children }: { children: ReactNode }) {
  return (
    <div className="bottom">
      <div className="inner">{children}</div>
    </div>
  );
}

const NO_PLAYERS: never[] = [];
export function TopBar() {
  const code = useStore((s) => s.code);
  const players = useStore((s) => s.room?.players ?? NO_PLAYERS);
  const me = useMyIndex();
  const [muted, setM] = useState(isMuted());
  return (
    <header className="topbar">
      <div className="logo">together<span className="h">♡</span><span className="w2">booth</span></div>
      <div className="spacer" />
      {code && (
        <button
          className="chip code"
          title="Copy invite link"
          onClick={() => {
            void navigator.clipboard?.writeText(inviteLink(code)).then(() => toast('Invite link copied ♡'));
          }}
        >
          {code}
        </button>
      )}
      <div className="people">
        {players.map((p, i) => (
          <span key={p.id} className={`person ${p.connected ? '' : 'off'}`} title={p.connected ? 'online' : 'offline'}>
            <span className="dot" style={{ background: PLAYER_COLOR_HEX[p.color] }}>{(p.name || '?').slice(0, 1).toUpperCase()}</span>
            <span className="n">{p.name || (i === me ? 'you' : '…')}{i === me ? ' (you)' : ''}</span>
          </span>
        ))}
      </div>
      <button
        className="icon-btn"
        aria-label={muted ? 'Unmute sounds' : 'Mute sounds'}
        onClick={() => {
          unlockAudio();
          setMuted(!muted);
          setM(!muted);
        }}
      >
        {muted ? '🔇' : '🔔'}
      </button>
      {code && (
        <button className="icon-btn" aria-label="Leave booth" title="Leave booth" onClick={() => confirm('Leave this booth?') && leaveRoom()}>
          ✕
        </button>
      )}
    </header>
  );
}

/** Shown when the other person drops off (phones do this when the screen locks). */
export function PartnerBanner() {
  const partner = usePartner();
  const status = useStore((s) => s.status);
  if (status === 'reconnecting')
    return <div className="banner">📶 Reconnecting you to the booth…</div>;
  if (partner && !partner.connected)
    return <div className="banner">💤 {partner.name || 'Your person'} lost connection. Waiting for them to come back…</div>;
  return null;
}

export function Toast() {
  const t = useStore((s) => s.toast);
  return t ? <div className="toast" role="status">{t}</div> : null;
}
