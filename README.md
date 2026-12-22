# personal-website

My personal website, laid out as a corkboard: a central paper with the usual
introduction, surrounded by experience, projects, stickies and a letter, tied
together with red string. The board is also the CMS: I rearrange and edit it
at `/admin`, and every open page updates live, with no redeploy.

One Next.js app does everything: the pages, and the API under `/api` that
stores the board in Vercel Blob and pushes changes to open pages with
server-sent events.

```
 /        ── GET /api/board, SSE /api/events ──▶ route handlers ──▶ Vercel Blob
 /admin   ── PUT /api/board, POST /api/upload ─▶ (src/app/api)      corkboard/board.json
                                                                    corkboard/media/*
```

| Route | |
| --- | --- |
| `GET /api/board` | The board JSON. |
| `PUT /api/board` | Save an edit (admin). |
| `GET /api/events` | SSE: an `event: board` with the whole board on connect and after every save. |
| `POST /api/login`, `GET /api/session` | Admin sign-in with the password; returns a signed session token. |
| `POST /api/upload` | Store an image (admin). PNG, JPEG, GIF, WebP and AVIF only, checked by content. |
| `GET /api/media/:name` | Images from a private Blob store, or from `.data/` locally. |
| `GET /api/health` | Board version, open streams on this instance, and which store is in use. |

## Using the board

Drag to pan, scroll or pinch to zoom (a two-finger trackpad scroll pans; ⌘/Ctrl-scroll zooms). Click a **pin** to fly along its string to the note at the other end; click again to follow the next string. Every note has an address from its title, so `/#memento` opens the board focused on Memento, and `[text](#memento)` in any note links there. `0` returns home, `+`/`−` zoom, and the arrow keys pan.

In `/admin`: add Paper, Letter, Sticky or Photo (a captioned polaroid) notes, or an Image, from the toolbar; drag to move; drag the corner handle to resize; drag a pin to move it anywhere on its note; select a note to edit its text, image, tilt, colour and strings in the side panel. **String** mode ties two pins together. Images you drop, paste or add with the Image button are pinned up as they are, with no frame, at their own width up to 480 px (they're scaled down in the browser before uploading). ⌘Z / ⇧⌘Z undo and redo, ⌫ deletes, ⌘D duplicates. Changes save automatically. Links inside notes need ⌘/Ctrl-click while editing.

Note text is a small Markdown: `**bold**`, `*italic*`, `` `tag` ``, `[text](url)`, `[text](#note-title)`, `![alt](image url)`, and lines starting with `#`, `-`, `>` or `---`.

## When the board can't be loaded

The page keeps a copy of the last board it saw in `localStorage`. If the API can't be reached, visitors see that copy under a banner saying so. A first-time visitor with no copy gets a plain "temporarily unavailable" page. Either way the page keeps retrying and switches to the live board as soon as the API answers.

## Running locally

```sh
npm install
ADMIN_PASSWORD=change-me npm run dev
```

Without `BLOB_READ_WRITE_TOKEN` the board and images are kept in `.data/` (git-ignored). On first load, the board starts from `src/lib/seed.json`. To develop against the real store, `vercel env pull .env.local`.

The cork in `public/cork/` is drawn by `scripts/cork-texture.html`: open it in a browser, adjust, and save the file over the old one.

## Configuration

| Variable | Default | |
| --- | --- | --- |
| `ADMIN_PASSWORD` | none | Password for `/admin`. `ADMIN_KEY` also works. Unset means read-only. |
| `BLOB_READ_WRITE_TOKEN` | none | Set by Vercel when a Blob store is connected to the project. Required on Vercel. |
| `BLOB_ACCESS` | `private` | Must match the Blob store's access: `private` or `public`. |
| `SESSION_SECRET` | from password | Signs admin sessions; by default, changing the password signs everyone out. |
| `SESSION_TTL_HOURS` | `168` | How long an admin sign-in lasts. |
| `BOARD_POLL_MS` | `3000` | How often an instance with open streams checks for saves made by other instances. |

## Deploying on Vercel, and what to know

1. Create a Blob store and connect it to the project (this sets `BLOB_READ_WRITE_TOKEN`). A **private** store is recommended; for a public store set `BLOB_ACCESS=public`.
2. Set `ADMIN_PASSWORD`, and deploy.

- **Live updates across instances.** Vercel may run several instances at once, and each has its own memory. A save reaches the streams on the instance that handled it at once. Other instances notice within `BOARD_POLL_MS`: while they have streams open they re-read the board with a conditional request, which costs almost nothing when nothing changed. With a public store, reads go through the CDN, so other instances can lag a save by up to a minute.
- **Stream length.** A function can't run forever, so `/api/events` closes each stream after 4.5 minutes (`maxDuration` is 300 s) and the browser reconnects by itself, skipping the board if it hasn't changed.
- **Concurrent saves** are ordered with conditional writes (`ifMatch`), so two instances can't overwrite each other's version silently.
- **Rate limits** (8 sign-in attempts per IP per 15 minutes, 60 failures an hour in total, 300 writes and 240 reads per IP per minute) live in each instance's memory, so they're per instance. Use a long password; for hard limits, add a Vercel Firewall rate-limit rule on `/api/login`.
- **Uploads** must be under 4 MB (Vercel's request limit is 4.5 MB). The admin page scales photos to at most 2400 px as WebP before sending, so in practice only large GIFs hit this.
- **No history.** The board is one blob, overwritten on each save; undo only covers the current admin session.
