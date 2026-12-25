<div align="center">
  <img src=".github/assets/d7tun6-avatar.jpg" alt="D7TUN6 avatar" width="120" />
  <h1>d7tun6.site</h1>
  <p>personal artist website for d7tun6.</p>
  <p>music, notes, release pages, blog posts, streaming links, shop, auth, and a fullscreen player.</p>
</div>

## stack

- **frontend**: solidjs + vite 8 + tailwind css 4
- **server**: bun + express 5 (server/), typescript built to dist-server/ for standalone runs; the production image runs the typescript source directly under bun (see deployment)
- **storage**: sqlite database file (`DB_PATH`, `/data/db/app.db` in the image) + local filesystem media (`public/media/`)
- **cache/queue**: redis for the background worker (`REDIS_URL`, required there); optional upstash/kv rest cache for the web server
- **background worker**: bun + ffmpeg (hls transcoding, downloads, zip assembly)
- **radio**: icecast + liquidsoap, shipped in the same image as separate entrypoint roles
- **admin panel**: solidjs spa (packages/admin), served by the web server

this project is bun-only. there is no node.js runtime, no npm, and no pm2 anywhere in the build or runtime path: dependencies, scripts, builds, tests, and the container image all run on bun.

## architecture

production is one container image (`d7tun6/site`) run as four containers, selected by the entrypoint argument (`server/container-entrypoint.ts`):

```
┌──────────────────────────────────────────────────┐
│  /data volume (sqlite db, generated manifests)   │
│  bind-mounted public/media/, content/            │
└────────┬──────────────────────┬──────────────────┘
         │                      │
  ┌──────▼──────┐       ┌───────▼────────┐
  │  web        │       │  worker        │
  │  bun server/│       │  bun worker/   │
  │  port 3001  │◄─jobs─│  ffmpeg + redis│
  └──────┬──────┘       └────────────────┘
         │                        │
  ┌──────▼──────┐       ┌─────────▼────────┐
  │  icecast    │◄──────│  liquidsoap      │
  │  port 8000  │ stream│  (radio/)        │
  └─────────────┘       └──────────────────┘
```

- `web` (default role): seeds generated manifests from the image seed if missing, then runs `bun server/index.ts`. express serves the built frontend from `dist/` and the api on `WEB_PORT`/`PORT` (default 3001). `/api/radio/stream` relays the loopback icecast stream; now-playing metadata comes from the icecast status endpoint.
- `worker`: runs `bun worker/index.ts` (redis streams → ffmpeg jobs).
- `icecast`: templates `radio/icecast.xml` with passwords from the environment/secrets and runs icecast on port 8000.
- `liquidsoap`: runs `radio/liquidsoap.liq`, broadcasting to icecast.

the web role also serves `/media/` straight from the bind-mounted media tree, so media files never go through a build step.

## what it does

- English-only site with canonical unprefixed routes (`/arts/music`, `/media-space/news`, `/give-money/merch`, ...) and legacy `/en`/`/ru` path aliases normalized client-side
- music release pages from `public/media/music`
- hls audio streaming with segmented playback
- fullscreen now-playing player
- release zip/track downloads with on-demand ffmpeg conversion (6 formats, sample rate, bit depth, channels, resampler, bitrate controls)
- blog index + per-post routes
- shop: product pages, cart, checkout + yookassa widget payments, x402 micro-payments
- email/password auth
- user account page with order history
- gallery with tag filtering, lightbox, and per-entry pages
- video catalogue with hls streaming
- 24/7 internet radio (icecast + liquidsoap)
- admin panel for managing all content

## quick start (local development)

### prerequisites

- `nix develop` (recommended, see below), or bun 1.4.x + ffmpeg installed directly

this repo ships a flake dev shell. `nix develop` provides bun, git, ffmpeg, redis, and the rest of the toolchain (including libstdc++ in `LD_LIBRARY_PATH` for the native sharp addon). there is no `shell.nix`/`nix-shell` anymore.

### setup

```bash
# enter the dev shell (all tools available)
nix develop

# install dependencies
bun install

# copy and configure env
cp .env.example .env
# edit .env with your secrets, redis url, admin credentials, etc.

# start development server (api + vite)
bun run dev
```

open `http://127.0.0.1:5173` (vite proxies/serves the frontend; the api listens on port 3001).

### checks

```bash
bun run test        # bun test runner (213 tests)
bun run typecheck   # typescript checks
bun run lint        # eslint
```

### build

```bash
bun run build       # full production build (manifests + frontend + server)
```

### background worker (standalone dev)

```bash
cd worker
bun install
bun run start       # bun worker/index.ts, needs REDIS_URL
```

in production the worker is not run this way — it is the `worker` role of the site image.

### admin panel

```bash
cd packages/admin
bun install
bun run dev         # http://127.0.0.1:5174
```

## commands

| script                      | description                                                         |
| --------------------------- | ------------------------------------------------------------------- |
| `bun run dev`               | api (background) + vite dev server                                  |
| `bun run dev:all`           | alias for `bun run dev`                                             |
| `bun run build`             | manifests + frontend + design check + server build                  |
| `bun run start`             | regenerate manifests, build, run production server from dist-server |
| `bun run start:api`         | build server to dist-server and run it (standalone, no docker)      |
| `bun run build:server`      | `tsc -p tsconfig.server.json` → dist-server/                        |
| `bun run preview`           | vite preview of the built frontend                                  |
| `bun run test`              | bun test runner (tests import from vitest; bun provides the runner) |
| `bun run test:watch`        | bun test runner, watch mode                                         |
| `bun run typecheck`         | `tsc -b --noEmit`                                                   |
| `bun run lint`              | eslint                                                              |
| `bun run lint:fix`          | eslint --fix                                                        |
| `bun run verify:design`     | fail the build if the approved design layer is missing from output  |
| `bun run generate:releases` | regenerate release manifest from `public/media/music/`              |
| `bun run generate:releases:force` | same, forced full regeneration                                |
| `bun run generate:shop`     | regenerate shop manifest from `public/media/shop/`                  |
| `bun run generate:blog`     | regenerate blog index from `content/`                               |

## environment variables

see `.env.example` for the full, commented list (app secrets, server, media paths, outbound proxy, worker/redis, bot auth key, x402 wallet, yookassa, shipping/tracking, smtp, ffmpeg tuning, radio).

| var              | required | description                                                                 |
| ---------------- | -------- | --------------------------------------------------------------------------- |
| `APP_SECRET`     | yes      | session encryption secret                                                   |
| `APP_ORIGIN`     | yes      | site origin url (e.g. `https://d7tun6.site`)                                |
| `ADMIN_EMAIL`    | yes      | admin login email                                                           |
| `ADMIN_PASSWORD` | yes      | admin login password (hashed with scrypt at rest)                           |
| `DB_PATH`        | no       | sqlite file path (default `server/generated/app.db`; `/data/db/app.db` in the image) |
| `WEB_PORT`/`PORT`| no       | web server port (default 3001)                                              |
| `HOSTNAME`       | no       | bind host (default `0.0.0.0` in the image)                                  |
| `REDIS_URL`      | worker   | redis connection string; the worker exits without it                        |
| `SITE_NAME`      | no       | site name used in logs/meta (default falls back to `VITE_SITE_TITLE`)       |

icecast/liquidsoap passwords (`ICE_SOURCE_PASSWORD`, `ICE_RELAY_PASSWORD`, `ICE_ADMIN_PASSWORD`) are read by the entrypoint from the environment or from secret files under `/run/secrets/` when those roles run in containers.

## deployment

### single container image (current production path)

```bash
docker build -t d7tun6/site .
```

the `Dockerfile` is bun end to end: the build stage is `oven/bun`, installs are `bun install --frozen-lockfile` (root, `packages/admin`, `worker`), and the runtime is a distroless image containing the bun binary plus ffmpeg, icecast2, liquidsoap, and the python essentia venv copied from their build stages. ci (`.github/workflows/container.yml`) builds the image on push/tags, trivy-scans it (report-only), and publishes `d7tun6/site` to docker hub.

run the four roles as four containers from that one image:

```bash
# web (default role)
podman run -d --name site --network=host \
  -v /data:/data:rw \                       # sqlite db + generated manifests
  -v ./public/media:/app/public/media:rw \
  -v ./content:/app/content:ro \
  -v ./generated:/app/src/generated:rw \
  -v ./server-generated:/app/server/generated:ro \
  --env-file .env \
  d7tun6/site:latest

# worker / icecast / liquidsoap: same image, different entrypoint arg
podman run -d --name site-worker  ... d7tun6/site:latest worker
podman run -d --name site-icecast ... d7tun6/site:latest icecast
podman run -d --name site-liquidsoap ... -v ./liquidsoap.liq:/app/radio/liquidsoap.liq:ro \
  d7tun6/site:latest liquidsoap
```

notes:

- the web role seeds missing generated manifests from `/app/generated-seed` inside the image; bind-mounted manifest dirs take precedence when present.
- the icecast role templates `radio/icecast.xml` (passwords, state/log dirs) into `/tmp` at startup — the file in the repo is a template, not a ready-to-copy config.
- production runs these as rootless podman containers with a read-only rootfs, host networking, and secrets delivered as files under `/run/secrets/`. the exact unit definitions live in the host infrastructure repo, not here.

### standalone (no docker)

```bash
bun install
cp .env.example .env   # edit .env
bun run start          # manifests + full build + bun dist-server/server/index.js
cd worker && bun install && bun run start   # worker, separate process
```

radio standalone: run icecast with a filled-in copy of `radio/icecast.xml`, then `liquidsoap radio/liquidsoap.liq` with the radio env vars from `.env.example` set. `radio/nixos-module.nix` is a legacy alternate for hosting the radio on nixos directly; it is not part of the current image deployment.

## project structure

```
├── packages/admin/    # admin spa (solidjs, vite)
├── radio/
│   ├── icecast.xml          # icecast config template (entrypoint fills secrets/paths)
│   ├── liquidsoap.liq       # broadcast script (schedule, playlists, metadata)
│   ├── playlist-generator.sh
│   └── nixos-module.nix     # legacy standalone radio hosting
├── scripts/
│   ├── generate-releases.ts # scan public/media/music/ → release manifest
│   ├── generate-shop.ts     # scan public/media/shop/ → shop manifest
│   ├── generate-blog.ts     # content/ → blog manifest
│   ├── generate-sitemap.ts
│   ├── verify-design.mjs    # design regression guard (bun run verify:design)
│   └── radio/               # radio asset generators (station idents)
├── server/
│   ├── container-entrypoint.ts # image entrypoint: web/worker/icecast/liquidsoap roles
│   ├── index.ts             # express entry point (api + static dist/)
│   ├── lib/                 # server libs (db, media-convert, radio, payments, ...)
│   ├── middleware/          # sessions, csrf, feature toggles
│   └── routes/              # express route handlers (auth, music, shop, radio, admin, ...)
├── src/
│   ├── lib/                 # frontend libs (i18n, player, audio engine, ...)
│   ├── components/          # solidjs components
│   └── styles/              # styles incl. the guarded design layer
├── worker/
│   ├── index.ts             # background worker (redis → ffmpeg jobs)
│   └── package.json
├── Dockerfile           # single production image (bun build + distroless runtime)
├── flake.nix            # dev shell — use `nix develop`
└── .env.example         # environment variable template
```

## content modules

### releases

releases live under `public/media/music/<AlbumName>/`:

- `cover/cover.jpg` - album artwork
- `cover/cover-preview.webp` - small preview
- `tracks/*.wav` - source audio files
- `notes/notes` - release notes
- `.links` - streaming platform links
- `.release-date` - release date (DD/MM/YYYY or YYYY-MM-DD), falls back to notes parsing
- `.release-type` - LP, EP, single, remaster (falls back to album metadata)
- `.release-hidden` - hide from listings

### gallery

entries at `public/media/gallery/<slug>/index.mdx`:

```yaml
---
title: 'entry title'
date: '2025-01-01'
tags: [concert, live]
cover: cover.jpg
images: [img1.jpg, img2.jpg]
---
```

### video

entries at `public/media/video/<slug>/index.mdx`:

```yaml
---
title: 'video title'
date: '2025-01-01'
duration: 120
thumbnail: thumb.webp
description: 'video description'
sources:
  - url: /media/video/example/hls/index.m3u8
    type: application/vnd.apple.mpegurl
---
```

## download system

on-demand ffmpeg transcoding with cache:

- formats: wav, flac, ogg-opus, ogg-vorbis, aiff, raw
- options: sample rate (8k-192k), bit depth (8/16/24/32/64), channels, resampler, bitrate
- cache: content-addressed by option hash
- zip: assembled from cached files on request

## license

all rights reserved
