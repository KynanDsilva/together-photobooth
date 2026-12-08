import { BIN, PLAYER_COLORS, isRoomCode, type ClientMsg, type PlayerColor } from '@together/shared';
import { booth } from './booth';
import { partnerCursors } from './cursors';
import { applyOp } from './media/deco';
import { uid } from './media/random';
import { net } from './net/net';
import { photos } from './photos';
import { toast, useStore } from './store';

const NAME_KEY = 'together.name';
const COLOR_KEY = 'together.color';

export const savedName = () => localStorage.getItem(NAME_KEY) ?? '';
export const savedColor = (): PlayerColor | undefined => {
  const c = localStorage.getItem(COLOR_KEY);
  return PLAYER_COLORS.includes(c as PlayerColor) ? (c as PlayerColor) : undefined;
};
export function rememberProfile(name: string, color: PlayerColor) {
  localStorage.setItem(NAME_KEY, name);
  localStorage.setItem(COLOR_KEY, color);
}

/** Per tab and per room: a reload keeps your seat, a second tab is a second person (handy for testing). */
function sessionFor(code: string) {
  const k = `together.session.${code}`;
  let s = sessionStorage.getItem(k);
  if (!s) {
    s = uid() + uid();
    sessionStorage.setItem(k, s);
  }
  return s;
}

net.setHandlers({
  status: (status, closeCode) => useStore.setState({ status, closedCode: closeCode ?? null }),
  message: (m) => {
    switch (m.t) {
      case 'welcome':
        useStore.setState({ me: m.you, error: null });
        return;
      case 'state': {
        photos.syncRun(m.state.run);
        const prev = useStore.getState().room;
        useStore.setState({ room: m.state });
        if (['LAYOUT', 'THEME', 'BOOTH'].includes(m.state.scene)) booth.prefetchPhotoModel();
        if (m.state.shoot) booth.schedule(m.state.shoot);
        else if (prev?.shoot) booth.cancelShots();
        return;
      }
      case 'deco':
        useStore.setState({ deco: m.items });
        return;
      case 'decoOp':
        useStore.setState((s) => ({ deco: applyOp(s.deco, m.op) }));
        return;
      case 'cursor':
        partnerCursors.onMessage(m);
        return;
      case 'need':
        booth.resend(m.shot);
        return;
      case 'error':
        if (m.code === 'full') useStore.setState({ error: m.message });
        else toast(m.message);
        return;
    }
  },
  binary: (u8) => {
    if (u8[0] === BIN.PREVIEW) booth.onPreview(u8);
    else if (u8[0] === BIN.PREVIEW_ACK) booth.onAck(u8);
    else if (u8[0] === BIN.PHOTO) photos.onChunk(u8);
  },
});

export function send(m: ClientMsg) {
  net.send(m);
}

export function joinRoom(code: string) {
  code = code.trim().toUpperCase();
  if (!isRoomCode(code)) return false;
  const url = new URL(location.href);
  url.searchParams.set('room', code);
  history.replaceState(null, '', url);
  useStore.setState({ code, room: null, me: null, error: null, deco: [] });
  net.connect(code, () => ({
    t: 'hello',
    session: sessionFor(code),
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    name: savedName() || undefined,
    color: savedColor(),
  }));
  return true;
}

export function leaveRoom() {
  net.close();
  booth.stop();
  const url = new URL(location.href);
  url.searchParams.delete('room');
  history.replaceState(null, '', url);
  useStore.setState({ code: null, room: null, me: null, error: null, deco: [] });
  partnerCursors.clear();
}

export const inviteLink = (code: string) => `${location.origin}${location.pathname}?room=${code}`;
