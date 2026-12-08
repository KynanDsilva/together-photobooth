import { useEffect, useState } from 'react';
import { FILTERS, shotsFor, stripGeometry, type FilterKey, type RoomState } from '@together/shared';
import { usePhotosVersion, useStrip } from '../hooks';
import { renderCell } from '../media/compose';
import { hashString } from '../media/random';
import { photos } from '../photos';
import { send } from '../session';
import { useStore } from '../store';
import { Bottom, CanvasHost, SceneHead } from '../ui/common';

/** One shot rendered as a small cell (both people on the theme's background). */
export function useShotThumb(room: RoomState, shot: number, width: number, filter: FilterKey = 'none') {
  const v = usePhotosVersion();
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  const has = photos.has(0, shot) || photos.has(1, shot);
  useEffect(() => {
    if (!has) return setCanvas(null);
    let dead = false;
    const cell = stripGeometry(room.layout).cells[0];
    const h = Math.round((width * cell.h) / cell.w);
    Promise.all([photos.layer(0, shot), photos.layer(1, shot)]).then(([a, b]) => {
      if (dead) return;
      setCanvas(renderCell(room.theme, filter, [a, b], width, h, 0, hashString(`${room.code}:${room.run}`)));
    });
    return () => {
      dead = true;
    };
  }, [room.layout, room.theme, room.run, room.code, shot, width, filter, has, v]);
  return canvas;
}

function ShotButton({ room, shot }: { room: RoomState; shot: number }) {
  const canvas = useShotThumb(room, shot, 360);
  const slot = room.strip.indexOf(shot);
  const onClick = () => {
    if (slot >= 0) return send({ t: 'slot', slot, shot: null });
    const free = room.strip.indexOf(null);
    send({ t: 'slot', slot: free >= 0 ? free : room.strip.length - 1, shot });
  };
  const missing = [0, 1].filter((p) => !room.got[p]?.[shot]).map((p) => room.players[p]?.name || 'someone');
  return (
    <div className="shot-wrap">
      <button className={`shot ${slot >= 0 ? 'on' : ''}`} data-cur={`shot:${shot}`} onClick={onClick} aria-pressed={slot >= 0} aria-label={`Shot ${shot + 1}`}>
        {canvas ? <CanvasHost canvas={canvas} /> : <div className="placeholder">waiting for<br />{missing.join(' & ')}…</div>}
        {slot >= 0 && <span className="badge">{slot + 1}</span>}
      </button>
      {canvas && (
        <button
          className="redo"
          data-cur={`redo:${shot}`}
          title={`Retake shot ${shot + 1}`}
          aria-label={`Retake shot ${shot + 1}`}
          onClick={() => send({ t: 'retake', shot })}
        >↻</button>
      )}
    </div>
  );
}

export function Pick() {
  const room = useStore((s) => s.room)!;
  const strip = useStrip(room);
  const shots = room.got[0]?.length ?? shotsFor(room.layout);
  const filled = room.strip.filter((v) => v !== null).length;
  return (
    <div className="scene">
      <SceneHead scene="PICK" title="Pick your favourites" sub={`Tap ${room.strip.length} shots for the strip. Tap again to take one out. ↻ retakes just that photo.`} />
      <div className="split">
        <div className="shots">
          {[...Array(shots).keys()].map((i) => <ShotButton key={i} room={room} shot={i} />)}
        </div>
        <div className={`strip-box ${room.layout}`} style={{ width: '100%' }} data-cur="strip">
          <CanvasHost canvas={strip} />
        </div>
      </div>
      <Bottom>
        <button className="btn ghost" onClick={() => confirm('Retake every photo? You can still go back from the booth before you both press Ready.') && send({ t: 'retake' })}>Retake all</button>
        <button className="btn" disabled={!filled} onClick={() => send({ t: 'next' })}>
          {filled < room.strip.length ? `Next (${filled}/${room.strip.length})` : 'Next: filter'}
        </button>
      </Bottom>
    </div>
  );
}

export function FilterPick() {
  const room = useStore((s) => s.room)!;
  const strip = useStrip(room);
  const first = room.strip.find((v) => v !== null) ?? 0;
  return (
    <div className="scene">
      <SceneHead scene="FILTER" title="Choose a filter" sub="It applies to the whole strip." />
      <div className="split">
        <div className={`strip-box ${room.layout}`} style={{ width: '100%' }} data-cur="strip">
          <CanvasHost canvas={strip} />
        </div>
        <div className="card">
          <div className="filter-row" style={{ flexWrap: 'wrap' }}>
            {(Object.keys(FILTERS) as FilterKey[]).map((f) => (
              <FilterOpt key={f} room={room} filter={f} shot={first} />
            ))}
          </div>
        </div>
      </div>
      <Bottom>
        <button className="btn ghost" onClick={() => send({ t: 'back' })}>Back</button>
        <button className="btn" onClick={() => send({ t: 'next' })}>Next: decorate</button>
      </Bottom>
    </div>
  );
}

function FilterOpt({ room, filter, shot }: { room: RoomState; filter: FilterKey; shot: number }) {
  const canvas = useShotThumb(room, shot, 160, filter);
  return (
    <button className={`filter-opt ${room.filter === filter ? 'on' : ''}`} data-cur={`filter:${filter}`} onClick={() => send({ t: 'filter', filter })}>
      <CanvasHost canvas={canvas} />
      <div style={{ marginTop: 6 }}>{FILTERS[filter].label}</div>
    </button>
  );
}
