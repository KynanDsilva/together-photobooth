import { create } from 'zustand';
import type { DecoItem, RoomState } from '@together/shared';
import type { NetStatus } from './net/net';

export type Store = {
  code: string | null;
  status: NetStatus;
  closedCode: number | null;
  error: string | null;
  me: string | null;
  room: RoomState | null;
  deco: DecoItem[];
  toast: string | null;
};

export const useStore = create<Store>(() => ({
  code: null,
  status: 'idle',
  closedCode: null,
  error: null,
  me: null,
  room: null,
  deco: [],
  toast: null,
}));

export const myIndexOf = (s: Pick<Store, 'room' | 'me'>) => s.room?.players.findIndex((p) => p.id === s.me) ?? -1;
export const useMyIndex = () => useStore(myIndexOf);
export const usePartner = () =>
  useStore((s) => {
    const i = myIndexOf(s);
    return s.room?.players.find((_, k) => k !== i) ?? null;
  });

let toastTimer: ReturnType<typeof setTimeout> | null = null;
export function toast(msg: string) {
  useStore.setState({ toast: msg });
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => useStore.setState({ toast: null }), 2600);
}
