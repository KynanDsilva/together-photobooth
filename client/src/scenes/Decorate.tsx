import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import {
  DECO_FONTS, DECO_LIMITS, STICKERS, stripGeometry,
  type DecoFont, type DecoItem, type DecoOp, type Sticker, type StickerKey, type Stroke, type TextItem,
} from '@together/shared';
import { displayScale, useStrip } from '../hooks';
import { applyOp, drawDeco, hitTest, textFont } from '../media/deco';
import { FONT_FAMILY } from '../media/fonts';
import { makeCanvas } from '../media/frames';
import { uid } from '../media/random';
import { loadStickers, stickerSrc } from '../media/stickers';
import { send } from '../session';
import { toast, usePartner, useStore } from '../store';
import { Bottom, CanvasHost, SceneHead } from '../ui/common';

type Tool = 'move' | 'crayon' | 'eraser' | 'text';
const INKS = ['#ff6f9a', '#ff9f43', '#f5c94c', '#3fbf84', '#4d94ff', '#9b6bff', '#5b4150', '#ffffff'];
const SIZES = [0.008, 0.016, 0.028];
const FONT_LABEL: Record<DecoFont, string> = { cute: 'Cute', hand: 'Handwritten', clean: 'Clean' };

function sendOp(op: DecoOp) {
  useStore.setState((s) => ({ deco: applyOp(s.deco, op) }));
  send({ t: 'deco', op });
}

export function Decorate() {
  const room = useStore((s) => s.room)!;
  const deco = useStore((s) => s.deco);
  const partner = usePartner();
  const base = useStrip(room);
  const g = stripGeometry(room.layout);
  const scale = displayScale(room);
  const Wd = Math.round(g.W * scale), Hd = Math.round(g.H * scale);
  const narrow = g.W < 800;

  const [tool, setTool] = useState<Tool>('move');
  const [ink, setInk] = useState(INKS[0]);
  const [size, setSize] = useState(SIZES[1]);
  const [selected, setSelected] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [font, setFont] = useState<DecoFont>('cute');
  const [textColor, setTextColor] = useState('#ff6f9a');
  const [loaded, setLoaded] = useState(0);

  const decoRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const draft = useRef<Stroke | null>(null);
  const drag = useRef<{ id: string; ox: number; oy: number; sent: number } | null>(null);
  // The finger/mouse/pen that started the current stroke or drag. Any other pointer (a second
  // finger, a resting palm) is ignored until it lifts, so it can't join or restart the line.
  const active = useRef<number | null>(null);
  // Everything already on the strip, drawn once per change (not once per pointer move).
  const layer = useRef<HTMLCanvasElement | null>(null);
  const frame = useRef(0);

  useEffect(() => {
    void loadStickers(STICKERS).then(() => setLoaded((n) => n + 1));
  }, []);

  /** Show the cached layer plus the stroke being drawn. Batched: at most once per screen frame. */
  const redraw = () => {
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      const c = decoRef.current?.getContext('2d');
      if (!c || !layer.current) return;
      c.clearRect(0, 0, Wd, Hd);
      c.drawImage(layer.current, 0, 0);
      if (draft.current) drawDeco(c, [draft.current], Wd, Hd, false); // an eraser rubs out the copy, same as the final strip
    });
  };
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  // Rebuild the cached layer only when the decorations (or the size, or loaded stickers) change.
  useEffect(() => {
    const l = layer.current && layer.current.width === Wd && layer.current.height === Hd ? layer.current : makeCanvas(Wd, Hd);
    layer.current = l;
    drawDeco(l.getContext('2d')!, deco, Wd, Hd);
    redraw();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deco, Wd, Hd, loaded, base]);

  const sel = useMemo(
    () => deco.find((d): d is Sticker | TextItem => d.id === selected && d.type !== 'stroke') ?? null,
    [deco, selected],
  );

  const norm = (e: RPointerEvent) => {
    const r = wrapRef.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };

  const onDown = (e: RPointerEvent) => {
    if (!base || active.current !== null) return; // already drawing/dragging with another pointer
    const { x, y } = norm(e);
    if (tool === 'crayon' || tool === 'eraser') {
      if (deco.filter((d) => d.type === 'stroke').length >= DECO_LIMITS.strokes) return toast('That’s a lot of doodles! Erase some first.');
      active.current = e.pointerId;
      e.currentTarget.setPointerCapture?.(e.pointerId);
      draft.current = {
        id: uid(), type: 'stroke', color: tool === 'eraser' ? '#000000' : ink, erase: tool === 'eraser',
        w: tool === 'eraser' ? size * 2.2 : size, pts: [x, y],
      };
      redraw();
      return;
    }
    const ctx = decoRef.current!.getContext('2d')!;
    const hit = hitTest(ctx, deco, x * Wd, y * Hd, Wd, Hd);
    if (hit) {
      setSelected(hit.id);
      active.current = e.pointerId;
      e.currentTarget.setPointerCapture?.(e.pointerId);
      drag.current = { id: hit.id, ox: x - hit.x, oy: y - hit.y, sent: 0 };
      if (deco[deco.length - 1]?.id !== hit.id) sendOp({ op: 'update', id: hit.id, patch: { toFront: true } });
    } else setSelected(null);
  };

  const onMove = (e: RPointerEvent) => {
    if (active.current === null || e.pointerId !== active.current) return;
    if (e.pointerType === 'mouse' && e.buttons === 0) return finish(e); // the release happened where we couldn't see it
    const { x, y } = norm(e);
    const now = performance.now();
    if (draft.current) {
      const p = draft.current.pts;
      const dx = x - p[p.length - 2], dy = y - p[p.length - 1];
      if (dx * dx + dy * dy > 0.00001 && p.length < DECO_LIMITS.points * 2) {
        p.push(Math.round(x * 10000) / 10000, Math.round(y * 10000) / 10000);
        redraw();
      }
      return;
    }
    const d = drag.current;
    if (d) {
      const patch = { x: x - d.ox, y: y - d.oy };
      useStore.setState((s) => ({ deco: applyOp(s.deco, { op: 'update', id: d.id, patch }) }));
      if (now - d.sent > 50) {
        d.sent = now;
        send({ t: 'deco', op: { op: 'update', id: d.id, patch } });
      }
    }
  };

  const onUp = (e: RPointerEvent) => {
    if (e.pointerId !== active.current) return; // another finger lifting: not ours
    finish(e);
  };

  /** Ends the current stroke or drag (on release, cancel, lost capture, or a move with no button down). */
  const finish = (e: RPointerEvent) => {
    active.current = null;
    if (draft.current) {
      const item = draft.current;
      draft.current = null;
      sendOp({ op: 'add', item });
      return;
    }
    const d = drag.current;
    drag.current = null;
    if (d) {
      const { x, y } = norm(e);
      sendOp({ op: 'update', id: d.id, patch: { x: x - d.ox, y: y - d.oy } });
    }
  };

  const count = (t: DecoItem['type']) => deco.filter((d) => d.type === t).length;
  const addSticker = (k: StickerKey) => {
    if (count('sticker') >= DECO_LIMITS.stickers) return toast('The strip is full of stickers!');
    const id = uid();
    sendOp({
      op: 'add',
      item: { id, type: 'sticker', k, x: 0.3 + Math.random() * 0.4, y: 0.2 + Math.random() * 0.5, s: narrow ? 0.24 : 0.14, r: (Math.random() - 0.5) * 0.5 },
    });
    setSelected(id);
    setTool('move');
  };
  const addText = () => {
    const t = text.trim();
    if (!t) return;
    if (count('text') >= DECO_LIMITS.texts) return toast('That’s the most text a strip can hold.');
    const id = uid();
    sendOp({ op: 'add', item: { id, type: 'text', text: t, x: 0.5, y: 0.45, s: narrow ? 0.09 : 0.055, r: 0, font, color: textColor } });
    setText('');
    setSelected(id);
    setTool('move');
  };
  const patchSel = (p: { s?: number; r?: number }) => sel && sendOp({ op: 'update', id: sel.id, patch: p });

  // Selection box, in % of the strip.
  let box: { left: string; top: string; width: string; height: string; transform: string } | null = null;
  if (sel) {
    let w: number, h: number;
    if (sel.type === 'sticker') w = h = sel.s * Wd;
    else {
      const c = decoRef.current?.getContext('2d');
      if (c) c.font = textFont(sel, Wd);
      w = (c?.measureText(sel.text).width ?? 100) + sel.s * Wd * 0.4;
      h = sel.s * Wd * 1.3;
    }
    box = {
      left: `${((sel.x * Wd - w / 2) / Wd) * 100}%`, top: `${((sel.y * Hd - h / 2) / Hd) * 100}%`,
      width: `${(w / Wd) * 100}%`, height: `${(h / Hd) * 100}%`, transform: `rotate(${sel.r}rad)`,
    };
  }

  return (
    <div className="scene">
      <SceneHead scene="DECORATE" title="Decorate together" sub={`You and ${partner?.name || 'your person'} are editing the same strip, live.`} />
      <div className="split">
        <div className={`strip-box ${room.layout}`} style={{ width: '100%' }} data-cur="strip">
          {base ? (
            <div
              ref={wrapRef}
              className="editor"
              style={{ cursor: tool === 'move' ? 'grab' : 'crosshair' }}
              onPointerDown={onDown}
              onPointerMove={onMove}
              onPointerUp={onUp}
              onPointerCancel={onUp}
              onLostPointerCapture={onUp}
            >
              <BaseCanvas canvas={base} />
              <canvas ref={decoRef} width={Wd} height={Hd} />
              {box && <div className="sel" style={box} />}
            </div>
          ) : (
            <CanvasHost canvas={null} />
          )}
        </div>

        <div className="card tools">
          <div className="pills" style={{ justifyContent: 'flex-start' }}>
            {(['move', 'crayon', 'eraser', 'text'] as Tool[]).map((t) => (
              <button key={t} className={`pill ${tool === t ? 'on' : ''}`} onClick={() => setTool(t)}>
                {{ move: '✋ move', crayon: '🖍️ crayon', eraser: '🧽 eraser', text: '🔤 text' }[t]}
              </button>
            ))}
          </div>

          {(tool === 'crayon' || tool === 'eraser') && (
            <div className="row">
              {tool === 'crayon' && (
                <div className="colors">
                  {INKS.map((c) => (
                    <button key={c} className={ink === c ? 'on' : ''} style={{ background: c }} aria-label={c} onClick={() => setInk(c)} />
                  ))}
                </div>
              )}
              <div className="pills">
                {SIZES.map((s, i) => (
                  <button key={s} className={`pill ${size === s ? 'on' : ''}`} onClick={() => setSize(s)}>{['thin', 'medium', 'thick'][i]}</button>
                ))}
              </div>
            </div>
          )}

          {tool === 'text' && (
            <form className="text-form" onSubmit={(e) => { e.preventDefault(); addText(); }}>
              <input value={text} maxLength={DECO_LIMITS.textLen} placeholder="miss you already ♡" onChange={(e) => setText(e.target.value)} />
              <div className="pills" style={{ justifyContent: 'flex-start' }}>
                {DECO_FONTS.map((f) => (
                  <button type="button" key={f} className={`pill ${font === f ? 'on' : ''}`} style={{ fontFamily: FONT_FAMILY[f] }} onClick={() => setFont(f)}>
                    {FONT_LABEL[f]}
                  </button>
                ))}
              </div>
              <div className="colors">
                {INKS.map((c) => (
                  <button type="button" key={c} className={textColor === c ? 'on' : ''} style={{ background: c }} aria-label={c} onClick={() => setTextColor(c)} />
                ))}
              </div>
              <button className="btn small" disabled={!text.trim()}>Add text</button>
            </form>
          )}

          {sel && tool === 'move' && (
            <div className="pills" style={{ justifyContent: 'flex-start' }}>
              <button className="pill" onClick={() => patchSel({ s: sel.s / 1.15 })}>➖ smaller</button>
              <button className="pill" onClick={() => patchSel({ s: Math.min(1, sel.s * 1.15) })}>➕ bigger</button>
              <button className="pill" onClick={() => patchSel({ r: sel.r - 0.2 })}>↺</button>
              <button className="pill" onClick={() => patchSel({ r: sel.r + 0.2 })}>↻</button>
              <button className="pill" onClick={() => { sendOp({ op: 'remove', id: sel.id }); setSelected(null); }}>🗑️ remove</button>
            </div>
          )}

          <div>
            <div className="muted" style={{ marginBottom: 6 }}>Stickers: tap to add, then drag</div>
            <div className="tray" data-cur="tray">
              {STICKERS.map((k) => (
                <button key={k} onClick={() => addSticker(k)} aria-label={`${k} sticker`}>
                  <img src={stickerSrc(k)} alt="" draggable={false} />
                </button>
              ))}
            </div>
          </div>
          {deco.length > 0 && (
            <button className="btn ghost small" onClick={() => confirm('Remove all decorations for both of you?') && sendOp({ op: 'clear' })}>
              Clear everything
            </button>
          )}
        </div>
      </div>
      <Bottom>
        <button className="btn ghost" onClick={() => send({ t: 'back' })}>Back</button>
        <button className="btn" onClick={() => send({ t: 'next' })}>Finish ♡</button>
      </Bottom>
    </div>
  );
}

/** The strip image under the editor, copied into a canvas the editor owns. */
function BaseCanvas({ canvas }: { canvas: HTMLCanvasElement }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!;
    c.width = canvas.width;
    c.height = canvas.height;
    c.getContext('2d')!.drawImage(canvas, 0, 0);
  }, [canvas]);
  return <canvas ref={ref} className="base" />;
}
