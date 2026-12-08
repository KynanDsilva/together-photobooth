import { expect, it } from 'vitest';
import { RoomLogic, type Conn } from './room';

it('relays previews in BOOTH with the sender stamped', () => {
  const room = new RoomLogic('ABCDEF');
  const got: unknown[] = [];
  const a: Conn = { send: () => {}, close: () => {} };
  const b: Conn = { send: (d) => got.push(d), close: () => {} };
  room.message(a, JSON.stringify({ t: 'hello', session: 'a', tz: 'UTC', name: 'A' }));
  room.message(b, JSON.stringify({ t: 'hello', session: 'b', tz: 'UTC', name: 'B' }));
  (room.state as { scene: string }).scene = 'BOOTH';
  got.length = 0;
  room.message(a, new Uint8Array([1, 1, 0xff, 7, 1, 2, 3, 4, 9, 9]).buffer);
  const bin = got.filter((d) => typeof d !== 'string') as ArrayBuffer[];
  expect(bin).toHaveLength(1);
  expect([...new Uint8Array(bin[0])]).toEqual([1, 1, 0, 7, 1, 2, 3, 4, 9, 9]);
});

it('passes preview acks back to the sender, only in BOOTH and only well-formed', () => {
  const room = new RoomLogic('ABCDEF');
  const toA: unknown[] = [];
  const a: Conn = { send: (d) => toA.push(d), close: () => {} };
  const b: Conn = { send: () => {}, close: () => {} };
  room.message(a, JSON.stringify({ t: 'hello', session: 'a', tz: 'UTC', name: 'A' }));
  room.message(b, JSON.stringify({ t: 'hello', session: 'b', tz: 'UTC', name: 'B' }));
  const acks = () => toA.filter((d) => typeof d !== 'string') as ArrayBuffer[];
  room.message(b, new Uint8Array([3, 7]).buffer);
  expect(acks()).toHaveLength(0); // not in the booth yet
  (room.state as { scene: string }).scene = 'BOOTH';
  room.message(b, new Uint8Array([3, 7]).buffer);
  room.message(b, new Uint8Array([3, 7, 1]).buffer); // malformed
  expect(acks()).toHaveLength(1);
  expect([...new Uint8Array(acks()[0])]).toEqual([3, 7]);
});
