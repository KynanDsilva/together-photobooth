# together booth ♡

A free, tiny photo booth for two people in two places. Both of you open the same booth code.
Each camera cuts its person out, and you're both placed side by side on one shared background.
Every shot is taken in the same second on both devices. Then you pick your favourites, choose a
filter, decorate the strip together live, and each person saves their own copy.

Nothing is stored. Rooms live in memory while someone is connected. Each device builds the final
PNG itself from the same inputs, so both copies match.

## Run it locally

```bash
npm install
npm run dev          # wrangler (rooms, :8787) + Vite (app, :5173)
```

Open http://localhost:5173, start a booth, and open the invite link in a **second window** (an
incognito window or another browser works). Each tab is its own person, so you can test alone.

### On a phone

Browsers only allow the camera over `https://` (or on `localhost`). Two options:

- **Same Wi-Fi:** run `npm run dev:phone` and open the `https://192.168.…:5173` address it prints
  (marked →) on your phone. Accept the self-signed certificate warning (Advanced → Proceed). If
  Windows asks about Node.js, allow Private networks. On the laptop use `https://localhost:5173`.
  The plain `npm run dev` only listens to this computer, so phones can't reach it.
- **Anywhere:** after `npm run dev`, run `npx cloudflared tunnel --url http://localhost:5173`
  and open the `https://…trycloudflare.com` link on both phones. The command keeps running (that
  is the tunnel), and the link is printed once, in a box near the top of its output. It changes
  every time you restart the tunnel. Close it with Ctrl+C when you're done.

## Deploy (free)

One Cloudflare Worker serves the app and the rooms (Durable Objects on the free plan):

```bash
npx wrangler login     # once
npm run deploy         # builds the client, deploys to https://together.<you>.workers.dev
```

The free plan should be plenty for personal use (check Cloudflare's current limits). A live booth
sends about 24 small messages a second (12 fps previews from each side). Cloudflare counts
WebSocket messages at 20 per request, so the daily free allowance covers many hours of booth time.

## Tests

```bash
npm test             # protocol, room server, mask measuring/placement, filters, sticker SVGs
npm run typecheck
```

## How it works

```
shared/   protocol.ts (scenes, messages, layouts, filters), geometry.ts (strip sizes), prompts.ts
server/   worker.ts (routing + Durable Object), room.ts (the whole room: seats, scene machine,
          synchronised shoot, photo relay, shared decorations)
client/   booth.ts (camera → cut-out → preview + shots), media/* (compositing, strip renderer,
          filters, themes, stickers), scenes/* (one screen per step)
```

- **Flow:** LOBBY → NAMES → LAYOUT → THEME → BOOTH → PICK → FILTER → DECORATE → DONE.
  The server owns the scene. Either person can move both of you forward.
- **Cut-out:** MediaPipe's selfie segmenter runs on each device (GPU, falling back to CPU, and to a
  rounded window if the device is too slow for live cut-outs; final photos are still cut out).
  The model only sees a 256 px picture, so its outline is re-fitted to the real edges of the
  full-size photo with a colour guided filter (`client/src/media/refine.ts`). The live picture
  gets the same at low resolution (skipped on slow phones) and is steadied across frames.
- **Sending cut-outs:** JPEG has no transparency and Safari can't encode WebP. So each frame is
  sent as one double-width JPEG: colour on the left, the mask on the right.
- **Same size, whatever the camera:** each person's head is measured from their mask and scaled to
  a common size and height. A portrait phone and a landscape laptop end up matching.
- **Same second:** the server sends a shot plan in server time. Each client corrects its clock
  NTP-style and fires its own timer (local tests: within ~10 ms of each other).
- **Cursors:** you see your person's pointer (a heart with their name) on every screen, plus a little
  sparkle where they click or tap. A phone and a laptop lay pages out differently, so a pointer is
  sent as "this far across *that* element" (a named `data-cur` spot or the button under it), and
  the other device finds the same element on its own page.
- **Photos:** full resolution (up to 1280 px), sent in 192 KB chunks. The server keeps them until
  the room ends, so a reload or reconnect gets everything back.

## Known limits

- The cut-out likes light: face a window or lamp. It handles heads and shoulders much better than
  hands or full bodies, which is why the pose prompts are upper-body poses.
- Locking the phone screen drops the connection. The booth waits and you rejoin where you were.
  If it happens mid-shoot, that shoot is cancelled and you tap Ready again.
- If both people leave, the room and its photos are gone. Save your strip on the last screen.
