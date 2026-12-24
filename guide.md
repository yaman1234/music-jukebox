# SongSangai — Project Status & Run Guide

> **SongSangai** (*"Listen Together on One Shared Queue"*) — Real-time collaborative YouTube jukebox, Personal Playlists, and Commercial Venue TV Signage platform.

## 1. Where the Project Is At

The project is **feature-complete through v2.0** (Phases 1–3 + Personal Playlists + Full B2B Venue Branding Suite + Smart TV Compatibility) as documented in [PROJECT_DOCUMENTATION.md](./PROJECT_DOCUMENTATION.md).

It is structured as an npm workspaces monorepo (`@vibequeue/shared`, `@vibequeue/server`, `@vibequeue/web`) and deployed in production on:
- **Frontend (`apps/web`):** Vercel (`NEXT_PUBLIC_SERVER_URL=https://music-jukebox.onrender.com`)
- **Backend (`apps/server`):** Render (`https://music-jukebox.onrender.com`)
- **Database:** Supabase PostgreSQL (IPv4 Session Pooler)

### What Is Built & Working Now
- **Monorepo & Shared Types (`packages/shared`)**
  - Shared TypeScript interfaces for rooms, participants, queue items (`PENDING`, `QUEUED`, `PLAYING`, `PLAYED`, `SKIPPED`, `REMOVED`), Venue Mode branding (`VenueThemePreset`, `VenueAccentColor`, `VenueBannerStyle`, `VenuePromoSlide`), playback state, YouTube search results, SponsorBlock skip segments, skip votes, Party Wrapped, Socket.IO event contracts, YouTube video & playlist ID parsers, anonymous YouTube playlist URL builder, duration formatter, and deterministic queue sorting (`isPinned DESC`, `netVotes DESC`, `addedAt ASC`).
- **Backend Server (`apps/server` — Fastify + Socket.IO + PostgreSQL)**
  - **REST Endpoints:** `GET /health`, `GET /api/stats`, `GET /api/rooms`, `GET /api/rooms/meta?codes=...` (batch metadata), `POST /api/rooms`, `GET /api/rooms/:code`, `GET /api/rooms/:code/wrapped`, `GET /api/songs/highlights`, `GET /api/youtube/search?q=...`, `GET /api/lyrics?title=...`.
  - **Real-Time Socket.IO Events:** `room:join`, `queue:add`, `queue:import_playlist`, `queue:vote`, `queue:remove`, `queue:pin`, `queue:reorder`, `queue:approve`, `queue:reject`, `queue:trigger_autodj`, `queue:requeue_history`, `playback:control`, `playback:skip_vote`, `room:update_settings`, `room:set_staff_pin`, `room:staff_auth`, `participant:set_role`, `participant:kick`, `chat:send`, `room:end`, and `reaction:send`.
  - **YouTube & Lyrics Services:**
    - `youtube.ts`: YouTube Data API v3 search, playlist import (up to 25 tracks), embeddable/livestream/duration validation, multi-seed artist-based Auto-DJ discovery with Unicode deduplication, and 24-hour TTL caching (falls back to oEmbed without an API key).
    - `sponsorblock.ts`: Queries SponsorBlock (`music_offtopic`, `intro`, `outro`) with 24-hour caching.
    - `lyrics.ts`: Queries free LRCLIB API for synced LRC karaoke lines or plain lyrics with 24-hour caching.
  - **Venue Mode, Security & Ownership:**
    - **Staff PIN & Venue Ownership Lock:** Host sets a 4–16 char Staff PIN (SHA-256 hashed in `rooms.staff_pin_hash`). When active, random guests never auto-claim or inherit Host on disconnect; staff authenticate on any device (`room:staff_auth`, rate-limited to 5 attempts/60s) to claim Host or Co-Host.
    - **Staff Approval Queue:** Optional `approvalRequired` mode routes guest requests into `pendingQueue` (`PENDING`) until Host/Co-Host clicks Approve or Reject.
    - **Venue Branding Sanitization:** Validates theme presets, `#RRGGBB` hex colors, `http(s)://` URLs, compressed logo/promo data URLs, and animated banner text/styles.
  - **Personal Playlists & Persistent Rooms:**
    - Custom room codes (`3–20` chars), `unlisted` privacy, and `loopPlaylist` (endlessly loops `PLAYED` tracks while excluding `REMOVED` tracks).
    - Rooms with songs or history stay `ACTIVE` indefinitely so daily office/cafe/personal rooms never need to be recreated; only 0-song empty rooms auto-end after 24 hours.
  - **Host Transfer, Radio Mode & DB Reliability:**
    - Immediate Host transfer on disconnect (Co-Host first, then earliest Guest; never promotes `TV Display`), with a 15-minute Original Host reclaim window and multi-socket tracking (`Map<string, Set<string>>`).
    - **Play When Empty (`keepPlayingWhenEmpty`):** Server-side unattended track advancement keeps rooms playing like 24/7 radio even with 0 browsers connected.
    - **PostgreSQL Persistence (`postgres.ts`):** Per-room sequential write queue (`enqueueRoomWrite`) prevents foreign-key races; `hydrateState` restores rooms across restarts and self-heals single-`ADMIN` and `nowPlaying` invariants. Falls back cleanly to in-memory if `DATABASE_URL` is unset.
- **Web Frontend (`apps/web` — Next.js 15 + React 19 + Tailwind CSS v3.4)**
  - **Smart TV & Cross-Browser CSS:** Migrated to **Tailwind CSS v3.4 + Autoprefixer** (no `@layer`, `oklch()`, or `color-mix()`) and `vh` viewport units so Samsung Tizen, LG webOS, Android TV, Fire TV, and older phones render 100% identically to desktop.
  - **Landing Page (`/`):** SongSangai hero, Create Room modal (standard room, Private PIN, Mood Starter Packs, or Personal Playlist with custom code), Join by Room Code/Name, Active Rooms list, Personal Playlists & Recent Rooms, Community Tracks, and Brave Browser mobile background-play guide.
  - **Room Page (`/room/[code]`):**
    - Branded Customer Phone experience when Venue Mode is configured (Venue Logo, Name, Tagline, Brand Color bar, **View Menu** button, 1-tap **Free Wi-Fi** pill, `@social` handle).
    - **Now Playing (#1)** with `YouTubePlayer`: isolated `playbackClock` (`useSyncExternalStore`) for zero-jank mobile rendering, Host Speaker vs. Synced mode, SponsorBlock auto-trim, Smooth Fade, Mute button, **Karaoke Cinema Mode** (`CinemaLyricsOverlay`), and radio-safe tab switching (hidden/unloading browser pauses never pause the room/TV stream).
    - **Right Panel:** Search/Add overlay + 5 tabs: **Queue** (with **Pending Approval** panel, Pin, Drag-and-Drop reorder, floating Top/Bottom scroll pills, manual **Trigger Auto-DJ Filler**), **Lyrics**, **Users** (with `(You)`, Co-Host/Transfer/Kick), **Chat**, and **History** (with **Add All**).
    - **Modals:** Compact **Rules** modal, **Staff Login** modal, **Venue Branding Studio** (`VenueStudioModal` with live 16:9 TV preview, direct Logo & Promo Photo upload/URL, 4 themes, custom hex color picker, up to 5 photo promo cards, 8s between-song spotlight toggle, 4 animated banner styles, Wi-Fi/Menu/Review URL, and Staff PIN), **QR Invite & Themed Printable Table Tent** (`QrInviteModal`), and **Party Wrapped** (`/room/[code]/wrapped`).
  - **Commercial Business TV Display (`/room/[code]/tv`):**
    - Zero-scroll (`h-screen w-screen overflow-hidden`) 2-zone signage layout with 4 themes (`Midnight Lounge`, `Warm Café`, `Daylight Minimal`, `Neon Club`), custom brand hex color, live clock, animated equalizer bars, always-visible `Sound` / `Lyrics` / `Cinema` controls, hidden YouTube native player chrome, rotating visual promo cards, optional 8s between-song full-screen promo spotlight, rotating Music / Google Review QR card, Free Guest Wi-Fi card, and 4 animated bottom custom message banners (`marquee`, `shimmer`, `pulse`, `neon_ticker`).
- **Automated Testing (`vitest`)**
  - **25 passing tests** across `packages/shared/src/youtube.test.ts`, `apps/server/src/store/roomStore.test.ts`, and `apps/server/src/server.integration.test.ts`.

---

## 2. Project Structure

```text
music-jukebox/
├── apps/
│   ├── server/
│   │   └── src/
│   │       ├── db/postgres.ts            # PostgreSQL pool, sequential write queue & hydration
│   │       ├── services/youtube.ts       # YouTube Data API v3 search, playlist import & Auto-DJ
│   │       ├── services/sponsorblock.ts  # SponsorBlock API skip segments + 24h cache
│   │       ├── services/lyrics.ts        # LRCLIB synced karaoke lyrics + 24h cache
│   │       ├── store/roomStore.ts        # Room, queue, voting, karma, Venue PIN & approval engine
│   │       ├── server.ts                 # Fastify REST + Socket.IO server factory
│   │       └── index.ts                  # Server entry point
│   └── web/
│       └── src/
│           ├── app/page.tsx              # SongSangai Landing, Personal Playlists & Active Rooms
│           ├── app/room/[code]/page.tsx  # Branded Host & Guest room view
│           ├── app/room/[code]/tv/       # Commercial Zero-Scroll TV Signage Display
│           ├── app/room/[code]/wrapped/  # Permanent shareable Party Wrapped recap page
│           ├── components/               # YouTubePlayer, AddSongPanel, VenueStudioModal, QrInviteModal, LyricsPanel, CinemaLyricsOverlay, SkipTugOfWar, FloatingReactions, PartyWrappedModal
│           └── lib/                      # playbackClock.ts, recentRooms.ts, venueTheme.ts
├── packages/
│   └── shared/                           # Shared TypeScript types, Socket.IO events & YouTube helpers
├── docker-compose.yml                    # Optional local PostgreSQL & Redis
├── package.json                          # Root npm workspaces & scripts
├── PROJECT_DOCUMENTATION.md
└── guide.md                              # This file
```

---

## 3. How to Run the Project

### Prerequisites
- **Node.js** (v20+ recommended) and **npm**
- *(Optional)* **Docker Desktop** for local PostgreSQL

### Step 1: Install Dependencies & Build Shared Package
From the project root (`g:\Vibe Coding\music-jukebox`):
```powershell
npm install
npm run build -w @vibequeue/shared
```

### Step 2: Environment Variables (Optional for Local Dev)
Copy the example files if you want to configure `YOUTUBE_API_KEY` or `DATABASE_URL`:
```powershell
Copy-Item apps/server/.env.example apps/server/.env
Copy-Item apps/web/.env.example apps/web/.env.local
```

Default values:
- `apps/server/.env`: `PORT=4000`, `CORS_ORIGIN=http://localhost:3000`, `YOUTUBE_API_KEY=`, `DATABASE_URL=`
- `apps/web/.env.local`: `NEXT_PUBLIC_SERVER_URL=http://localhost:4000`

### Step 3: Start the Development Servers
```powershell
npm run dev
```
- **Web App:** http://localhost:3000
- **Backend Health Check:** http://localhost:4000/health

---

## 4. Useful Commands

| Command | Description |
| :--- | :--- |
| `npm run dev` | Run both `@vibequeue/server` and `@vibequeue/web` concurrently |
| `npm run dev:server` | Run only the Fastify + Socket.IO server (`tsx watch`) |
| `npm run dev:web` | Run only the Next.js frontend on port 3000 |
| `npm run build` | Build `shared`, `server`, and `web` in order |
| `npm run typecheck` | Type-check all three workspaces |
| `npm test` | Run all 25 Vitest unit & Socket.IO integration tests |
| `docker compose up -d` | *(Optional)* Start local PostgreSQL (5432) and Redis (6379) |
