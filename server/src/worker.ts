import { isRoomCode } from '@together/shared';
import { RoomLogic, type Conn } from './room';

export interface Env {
  ROOMS: DurableObjectNamespace;
  ASSETS?: Fetcher;
}

/**
 * Routes `/api/room/:code/ws` to that room's Durable Object; everything else is the built client
 * (served by Workers Static Assets in production, by Vite in development).
 */
export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const m = url.pathname.match(/^\/api\/room\/([A-Z0-9]+)\/ws$/);
    if (m) {
      const code = m[1];
      if (!isRoomCode(code)) return new Response('bad room code', { status: 400 });
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('expected websocket', { status: 426 });
      const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
      return stub.fetch(new Request(`https://room/${code}`, req));
    }
    if (url.pathname === '/api/health') return new Response('ok');
    if (env.ASSETS) return env.ASSETS.fetch(req);
    return new Response('not found', { status: 404 });
  },
};

/**
 * One instance per room code. Plain (non-hibernating) WebSockets keep the instance — and its
 * in-memory state — alive for exactly as long as someone is connected, which is what a booth
 * session needs. Nothing is written to storage: when both people leave, the room is gone.
 */
export class RoomDO implements DurableObject {
  private logic: RoomLogic | null = null;

  constructor(_state: DurableObjectState, _env: Env) {}

  async fetch(req: Request): Promise<Response> {
    const code = new URL(req.url).pathname.slice(1);
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    server.accept();
    try {
      server.binaryType = 'arraybuffer';
    } catch {
      /* older runtimes always deliver ArrayBuffer */
    }

    const logic = (this.logic ??= new RoomLogic(code));
    const conn: Conn = {
      send: (d) => {
        try {
          server.send(d);
        } catch {
          /* socket already closing */
        }
      },
      close: (c, r) => {
        try {
          server.close(c, r);
        } catch {
          /* already closed */
        }
      },
    };
    server.addEventListener('message', (e) => {
      const d = e.data as string | ArrayBuffer | Blob;
      if (typeof d === 'string' || d instanceof ArrayBuffer) logic.message(conn, d);
      // Recent runtimes default binary frames to Blob; binaryType (set above) asks for ArrayBuffer; this is the fallback.
      else if (d && typeof (d as Blob).arrayBuffer === 'function') void (d as Blob).arrayBuffer().then((b) => logic.message(conn, b));
    });
    const gone = () => logic.close(conn);
    server.addEventListener('close', gone);
    server.addEventListener('error', gone);
    return new Response(null, { status: 101, webSocket: client });
  }
}
