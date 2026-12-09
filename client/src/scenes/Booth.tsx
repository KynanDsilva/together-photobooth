import { useEffect, useMemo, useRef, useState } from 'react';
import { SHOT_DELAYS, countdownStart, fireAt, stripGeometry, type ShotPlan } from '@together/shared';
import { booth, showLiveDebug } from '../booth';
import { useBoothStatus } from '../hooks';
import { drawPerson, paintCellBackground } from '../media/compose';
import { ctx2d, makeCanvas, type PersonLayer } from '../media/frames';
import { smoothMetrics, type MaskMetrics } from '../media/measure';
import { beep, unlockAudio } from '../media/sound';
import { net } from '../net/net';
import { send } from '../session';
import { useMyIndex, usePartner, useStore } from '../store';
import { Bottom, SceneHead } from '../ui/common';

type Phase =
  | { kind: 'idle' }
  | { kind: 'lead' }
  | { kind: 'count'; shot: number; n: number }
  | { kind: 'flash'; shot: number }
  | { kind: 'gap'; shot: number }
  | { kind: 'developing' };

function phaseAt(plan: ShotPlan | null, now: number): Phase {
  if (!plan) return { kind: 'idle' };
  if (now < plan.t0) return { kind: 'lead' };
  for (let i = 0; i < plan.shots; i++) {
    const cs = countdownStart(plan, i), fa = fireAt(plan, i);
    if (now >= cs && now < fa) return { kind: 'count', shot: i, n: Math.ceil((fa - now) / 1000) };
    if (now >= fa && now < fa + 450) return { kind: 'flash', shot: i };
    if (now >= fa && now < fa + plan.gap && i < plan.shots - 1) return { kind: 'gap', shot: i };
  }
  return { kind: 'developing' };
}

function useShootPhase(plan: ShotPlan | null) {
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const last = useRef('');
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const p = phaseAt(plan, net.serverNow());
      const k = JSON.stringify(p);
      if (k !== last.current) {
        last.current = k;
        setPhase(p);
        if (p.kind === 'count') beep(p.n === 1);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [plan]);
  return phase;
}

/** The live "together" view: the theme's place, my partner, and me, drawn exactly like a strip cell. */
function Stage({ meIdx, partnerName, children }: { meIdx: number; partnerName: string; children?: React.ReactNode }) {
  const room = useStore((s) => s.room)!;
  const cell = stripGeometry(room.layout).cells[0];
  const W = 960, H = Math.round((W * cell.h) / cell.w);
  const ref = useRef<HTMLCanvasElement>(null);
  const bg = useMemo(() => {
    const c = makeCanvas(W, H);
    paintCellBackground(ctx2d(c), room.theme, W, H, 0);
    return c;
  }, [room.theme, W, H]);
  const [partnerLive, setPartnerLive] = useState(false);

  useEffect(() => {
    const c = ref.current!;
    const ctx = ctx2d(c);
    const seen: (PersonLayer | null)[] = [null, null];
    const sm: (MaskMetrics | null)[] = [null, null];
    let raf = 0, live = false;
    const draw = () => {
      ctx.drawImage(bg, 0, 0);
      const fresh = performance.now() - booth.partnerAt < 3000;
      if (fresh !== live) setPartnerLive((live = fresh));
      for (const side of [0, 1] as const) {
        const layer = side === meIdx ? booth.self : fresh ? booth.partner : null;
        if (!layer) continue;
        if (layer !== seen[side]) {
          const prev = seen[side];
          const resized = prev && (prev.w !== layer.w || prev.h !== layer.h);
          sm[side] = smoothMetrics(resized ? null : sm[side], layer.m);
          seen[side] = layer;
        }
        drawPerson(ctx, layer, W, H, side, { metrics: layer.cut ? sm[side] : null });
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [bg, meIdx, W, H]);

  return (
    <div className="stage" data-cur="stage" style={{ maxWidth: `calc(62vh * ${cell.w / cell.h})`, margin: '0 auto' }}>
      <canvas ref={ref} width={W} height={H} />
      {!partnerLive && (
        <div className="overlay" style={{ justifyContent: 'flex-end', paddingBottom: 40 }}>
          <div className="note">⏳ waiting for {partnerName}’s camera…</div>
        </div>
      )}
      {showLiveDebug && <LiveReadout />}
      {children}
    </div>
  );
}

/** `?debug=1`: how far behind my partner's live picture is, and why. */
function LiveReadout() {
  const live = useBoothStatus().live;
  if (!live) return <div className="live-readout">live: waiting…</div>;
  const d = live.shown ?? live.delay;
  const tone = d === null ? '' : d < 250 ? 'good' : d < 500 ? 'ok' : 'bad';
  const ms = (v: number | null) => (v === null ? '–' : `${v} ms`);
  return (
    <div className={`live-readout ${tone}`}>
      on screen {ms(live.shown)} (arrives {ms(live.delay)}) · in {live.fps} fps · out {live.sendFps} fps · rtt {ms(live.rtt)}
      {' '}· work {ms(live.work)}{live.lite ? ` · lite ${live.lite}` : ''}
    </div>
  );
}

export function Booth() {
  const room = useStore((s) => s.room)!;
  const meIdx = useMyIndex();
  const partner = usePartner();
  const st = useBoothStatus();
  const plan = room.shoot;
  const phase = useShootPhase(plan);
  const me = room.players[meIdx];
  const partnerName = partner?.name || 'your person';

  useEffect(() => {
    void booth.start();
    return () => booth.stop();
  }, []);

  const shotsDone = plan
    ? [...Array(plan.shots).keys()].filter((i) => net.serverNow() >= fireAt(plan, i)).length
    : 0;
  const promptFor = (i: number) => plan?.prompts[i] ?? '';

  const cutLabel =
    !st.cutoutPref ? 'off'
      : st.seg === 'loading' || st.seg === 'off' ? 'loading…'
        : st.seg === 'failed' ? 'unavailable'
          : st.slow ? 'too slow here' : 'on';

  return (
    <div className="scene">
      <SceneHead
        scene="BOOTH"
        title={plan ? 'Smile!' : room.retake ? (room.retake.shot !== null ? `Retake shot ${room.retake.shot + 1}` : 'Retake all shots') : 'The booth'}
        sub={plan
          ? (plan.only !== undefined ? `Redoing shot ${plan.only + 1} · ${plan.delay}s` : `${plan.shots} shots · ${plan.delay}s each`)
          : room.retake
            ? (room.retake.shot !== null
              ? 'Just this one photo. Everything else stays as it is.'
              : 'A whole new set. Your current photos stay until you both press Ready.')
            : `You’re on the ${meIdx === 0 ? 'left' : 'right'}, ${partnerName} is on the ${meIdx === 0 ? 'right' : 'left'}.`}
      />
      {/* While shooting the stage takes the whole width; the controls only matter before. */}
      <div className={plan ? '' : 'split'}>
        <div>
          {st.camera === 'error' ? (
            <div className="card full-center">
              <div style={{ fontSize: 40 }}>📷</div>
              <div>{st.cameraError}</div>
              <button className="btn" onClick={() => void booth.start()}>Try again</button>
            </div>
          ) : (
            <Stage meIdx={meIdx} partnerName={partnerName}>
              {phase.kind === 'lead' && (
                <>
                  <div className="prompt"><small>1/{plan!.shots}</small>{promptFor(0)}</div>
                  <div className="overlay"><div className="count" style={{ fontSize: 54 }}>get ready!</div></div>
                </>
              )}
              {phase.kind === 'count' && (
                <>
                  <div className="prompt"><small>{phase.shot + 1}/{plan!.shots}</small>{promptFor(phase.shot)}</div>
                  <div className="overlay"><div className="count" key={`${phase.shot}-${phase.n}`}>{phase.n}</div></div>
                </>
              )}
              {phase.kind === 'flash' && <div className="flash" key={phase.shot} />}
              {phase.kind === 'gap' && (
                <div className="prompt"><small>next</small>{promptFor(phase.shot + 1)}</div>
              )}
              {phase.kind === 'developing' && (
                <div className="overlay"><div className="note center" style={{ gap: 8 }}><div className="spinner" />Developing your photos…</div></div>
              )}
              {plan && (
                <div className="shot-dots">
                  {[...Array(plan.shots).keys()].map((i) => <i key={i} className={i < shotsDone ? 'done' : ''} />)}
                </div>
              )}
              {st.camera === 'starting' && (
                <div className="overlay"><div className="note">Starting your camera…</div></div>
              )}
            </Stage>
          )}
        </div>

        {!plan && (
          <div className="booth-side">
            <div className="card" style={{ display: 'grid', gap: 14 }}>
              <div className="ready-state">
                <span className={me?.ready ? 'yes' : ''}>{me?.ready ? '✓ you’re ready' : 'you: not ready'}</span>
                <span className={partner?.ready ? 'yes' : ''}>{partner?.ready ? `✓ ${partnerName} is ready` : `${partnerName}: not ready`}</span>
              </div>
              <div>
                <div className="muted" style={{ marginBottom: 6 }}>Seconds per shot</div>
                <div className="pills" style={{ justifyContent: 'flex-start' }}>
                  {SHOT_DELAYS.map((d) => (
                    <button key={d} className={`pill ${room.delay === d ? 'on' : ''}`} onClick={() => send({ t: 'delay', delay: d })}>
                      {d}s
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <div className="muted" style={{ marginBottom: 6 }}>Your camera</div>
                <div className="pills" style={{ justifyContent: 'flex-start' }}>
                  <button className={`pill ${st.cutoutPref ? 'on' : ''}`} onClick={() => booth.setCutout(!st.cutoutPref)}>
                    ✂️ cut-out: {cutLabel}
                  </button>
                  {st.canFlip && <button className="pill" onClick={() => void booth.flip()}>🔄 flip</button>}
                </div>
                {st.slow && st.cutoutPref && (
                  <p className="muted" style={{ margin: '8px 0 0' }}>
                    This device is struggling with the cut-out, so you’re in a little window instead. Tap to try again.
                  </p>
                )}
              </div>
            </div>
            <div className="tip">
              💡 Face a window or lamp and keep your head and shoulders in view. Good light makes a cleaner cut-out.
            </div>
          </div>
        )}
      </div>

      {!plan && (
        <Bottom>
          <button className="btn ghost" onClick={() => send({ t: 'back' })}>{room.retake ? 'Back to your photos' : 'Back'}</button>
          <button
            className={`btn ${me?.ready ? 'ghost' : ''}`}
            disabled={st.camera !== 'on' || !partner?.connected}
            onClick={() => {
              unlockAudio();
              send({ t: 'ready', on: !me?.ready });
            }}
          >
            {me?.ready ? `Waiting for ${partnerName}… (tap to cancel)` : 'I’m ready ♡'}
          </button>
        </Bottom>
      )}
    </div>
  );
}
