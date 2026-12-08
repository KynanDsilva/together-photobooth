// wrangler refuses to start if the assets directory is missing; in dev Vite serves the client.
import { mkdirSync } from 'node:fs';
mkdirSync(new URL('../../client/dist', import.meta.url), { recursive: true });
