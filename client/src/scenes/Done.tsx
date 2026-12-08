import { useEffect, useState } from 'react';
import { stripGeometry, type StickerKey } from '@together/shared';
import { buildSpec, usePhotosVersion } from '../hooks';
import { drawDeco } from '../media/deco';
import { ctx2d, makeCanvas } from '../media/frames';
import { loadStickers } from '../media/stickers';
import { renderStrip, stripDate } from '../media/strip';
import { leaveRoom, send } from '../session';
import { toast, useStore } from '../store';
import { Bottom, SceneHead } from '../ui/common';

/** Both devices build the final PNG themselves from the same inputs, so nothing is stored anywhere. */
export function Done() {
  const room = useStore((s) => s.room)!;
  const deco = useStore((s) => s.deco);
  const v = usePhotosVersion();
  const [out, setOut] = useState<{ url: string; blob: Blob } | null>(null);
  const date = stripDate(room.shotAt, room.players[0]?.tz);
  const fileName = `together-${date.replaceAll('.', '-')}.png`;

  useEffect(() => {
    let dead = false, url = '';
    (async () => {
      const spec = await buildSpec(room);
      const base = await renderStrip(spec, 1);
      const g = stripGeometry(room.layout);
      await loadStickers(new Set(deco.flatMap((d) => (d.type === 'sticker' ? [d.k as StickerKey] : []))));
      const layer = makeCanvas(g.W, g.H);
      drawDeco(ctx2d(layer), deco, g.W, g.H);
      ctx2d(base).drawImage(layer, 0, 0);
      const blob = await new Promise<Blob>((res, rej) => base.toBlob((b) => (b ? res(b) : rej(new Error('export failed'))), 'image/png'));
      if (dead) return;
      url = URL.createObjectURL(blob);
      setOut({ url, blob });
    })().catch((e) => {
      console.error(e);
      toast('Couldn’t build the strip. Try going back and forward again.');
    });
    return () => {
      dead = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [room, deco, v]);

  const file = out ? new File([out.blob], fileName, { type: 'image/png' }) : null;
  const canShare = !!file && !!navigator.canShare?.({ files: [file] });

  return (
    <div className="scene">
      <SceneHead scene="DONE" title="Your strip is ready ♡" sub="It’s on both your screens. Each of you can save your own copy." />
      <div className="split">
        <div className={`strip-box ${room.layout} final`} style={{ width: '100%' }} data-cur="strip">
          {out ? <img src={out.url} alt={`Photo strip of ${room.players.map((p) => p.name).join(' and ')}`} /> : <div className="full-center"><div className="spinner" /></div>}
        </div>
        <div className="card done-actions">
          <a className="btn" href={out?.url} download={fileName} aria-disabled={!out} onClick={(e) => !out && e.preventDefault()}>
            ⬇️ Download PNG
          </a>
          {canShare && (
            <button className="btn blue" onClick={() => void navigator.share({ files: [file!], title: 'together booth' }).catch(() => undefined)}>
              📤 Share / Save to Photos
            </button>
          )}
          <p className="muted" style={{ margin: 0 }}>On iPhone you can also press and hold the strip, then tap “Save to Photos”.</p>
          <button className="btn ghost" onClick={() => send({ t: 'back' })}>✏️ Edit decorations</button>
          <button className="btn ghost" onClick={() => confirm('Shoot a brand-new strip? This one stays saved only if you downloaded it.') && send({ t: 'retake' })}>
            📸 Take another strip
          </button>
          <button className="btn ghost" onClick={() => confirm('Leave the booth?') && leaveRoom()}>Leave booth</button>
        </div>
      </div>
      <Bottom>
        <a className="btn" href={out?.url} download={fileName} onClick={(e) => !out && e.preventDefault()}>Save my copy ♡</a>
      </Bottom>
    </div>
  );
}
