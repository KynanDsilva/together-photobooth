import { useEffect, useState, useSyncExternalStore } from 'react';
import { stripGeometry, type FilterKey, type RoomState } from '@together/shared';
import { booth } from './booth';
import { hashString } from './media/random';
import { renderStrip, stripDate, type StripSpec } from './media/strip';
import { photos } from './photos';

export const usePhotosVersion = () => useSyncExternalStore(photos.subscribe, photos.getVersion);
export const useBoothStatus = () => useSyncExternalStore(booth.subscribe, booth.getStatus);

export type StripOverrides = { filter?: FilterKey; withPhotos?: boolean };

export async function buildSpec(room: RoomState, o: StripOverrides = {}): Promise<StripSpec> {
  const withPhotos = o.withPhotos ?? true;
  const slots = await Promise.all(
    room.strip.map(async (shot) => {
      if (shot === null || !withPhotos) return null;
      // The key must describe the photos these layers come from, so take it in the same instant.
      // Taken after the await, a photo that landed meanwhile (all of them do, in a burst, after a
      // reload) got the key while the cell was drawn without it, and the render cache kept that
      // incomplete cell for good.
      const key = photos.cellKey(shot);
      const people = await Promise.all([photos.layer(0, shot), photos.layer(1, shot)]);
      return { key, people: people as [typeof people[0], typeof people[1]] };
    }),
  );
  return {
    layout: room.layout,
    theme: room.theme,
    custom: room.custom,
    filter: o.filter ?? room.filter,
    slots,
    names: [room.players[0]?.name ?? '', room.players[1]?.name ?? ''],
    date: stripDate(room.shotAt, room.players[0]?.tz),
    seed: hashString(`${room.code}:${room.run}`),
  };
}

/** Display scale: the strip's long side lands around 900 px — crisp on phones, quick to draw. */
export const displayScale = (room: RoomState) => 900 / stripGeometry(room.layout).H;

/** Renders the strip (without decorations) whenever anything that shows on it changes. */
export function useStrip(room: RoomState | null, o: StripOverrides & { scale?: number } = {}) {
  const v = usePhotosVersion();
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  const key = room
    ? JSON.stringify([
        room.layout, room.theme, room.custom, o.filter ?? room.filter, room.strip, room.run, room.shotAt,
        room.players.map((p) => p.name), o.withPhotos, o.scale, v,
      ])
    : '';
  useEffect(() => {
    if (!room) return;
    let dead = false;
    (async () => {
      const spec = await buildSpec(room, o);
      const c = await renderStrip(spec, o.scale ?? displayScale(room));
      if (!dead) setCanvas(c);
    })().catch((e) => console.error('strip render', e));
    return () => {
      dead = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return canvas;
}
