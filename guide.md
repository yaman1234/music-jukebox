# VibeQueue — Project Status & Run Guide

## 1. Where the Project Is At

The project has completed **Phase 1 (Core MVP)**, **Phase 2 (Beta Playback)**, and **Phase 3 (Gamification, Social & Party Experience — M4: Feature Complete v1)** from [PROJECT_DOCUMENTATION.md](./PROJECT_DOCUMENTATION.md).

A full working end-to-end social jukebox is built as an npm workspaces monorepo (`@vibequeue/shared`, `@vibequeue/server`, `@vibequeue/web`).

### What Is Built & Working Now
- **Monorepo & Shared Types (`packages/shared`)**
  - Shared TypeScript interfaces for rooms, participants, queue items, playback state, YouTube search results, SponsorBlock skip segments, skip votes, Party Wrapped, Socket.IO event contracts, YouTube video & playlist ID parsers, anonymous YouTube playlist URL builder (`buildYouTubePlaylistUrl`), duration formatter, and deterministic queue sorting (`netVotes DESC`, `addedAt ASC`).
- **Backend Server (`apps/server` — Fastify + Socket.IO)**
  - REST endpoints: `GET /health`, `POST /api/rooms`, `GET /api/rooms/:code`, `GET /api/rooms/:code/wrapped`, `GET /api/youtube/search?q=...`, `GET /api/lyrics?title=...`.
  - Real-time Socket.IO handlers: `room:join`, `queue:add`, `queue:import_playlist`, `queue:vote`, `queue:remove`, `playback:control`, `playback:skip_vote`, `room:update_settings`, `participant:set_role`, `room:end`, and `reaction:send`.
  - **YouTube Service (`apps/server/src/services/youtube.ts`)**:
    - Keyword search & bulk playlist import (up to 25 tracks) via YouTube Data API v3 (when `YOUTUBE_API_KEY` is set) with 24-hour TTL caching.
    - Video metadata & validation: rejects non-embeddable videos, livestreams, duplicates, and tracks exceeding the room's max duration; falls back to YouTube oEmbed when `YOUTUBE_API_KEY` is not configured.
  - **SponsorBlock Service (`apps/server/src/services/sponsorblock.ts`)**:
    - Queries the public SponsorBlock API (`music_offtopic`, `intro`, `outro`) with 24-hour caching and attaches skip intervals to queued tracks.
  - **Gamification, Discovery & Session Lifecycle**:
    - **Auto-DJ Filler**: When enabled and the queue hits 0 tracks, automatically queues 2 related songs based on the room's most-upvoted history (with curated preset fallback).
    - **Quick-Add Mood Presets**: One-tap starter packs (`Lo-Fi Study`, `2000s Throwbacks`, `House Party`, `Road Trip Classics`) on room creation.
    - **Blind / Mystery Mode ("Aux Roulette")**: Hides who queued each song until it finishes playing, then broadcasts `room:mystery_reveal` and awards `+10` bonus DJ Karma.
    - **Pass the Mic (Co-Host & Host Transfer)**: Host can promote guests to `CO_HOST` or transfer primary `ADMIN` Host ownership cleanly.
    - **Room Passcode (Private Rooms)**: Optional 4-digit PIN (SHA-256 hashed in PostgreSQL) required for guests joining private rooms.
    - **Synced Lyrics Service (`apps/server/src/services/lyrics.ts`)**: Queries free LRCLIB API for synced karaoke LRC lines or plain lyrics with 24-hour caching.
    - **Vote-Token Economy**: `TOKENS` mode deducts Vibe Tokens for `+1` votes or `+3` Super-Boosts and automatically refills `+1` token every 3 minutes (capped at 10).
    - **DJ Karma**: Awards karma to song submitters on upvotes/boosts and `+5` (`+10` in Mystery Mode) completion karma when tracks play through cleanly.
    - **Host Reconnect Grace Period**: Keeps rooms alive for 5 minutes if the Host disconnects accidentally and broadcasts `room:host_status`.
  - **PostgreSQL Persistence (`apps/server/src/db/postgres.ts`)**:
    - Automatically connects to `DATABASE_URL` (with SSL for cloud providers like Supabase/Neon, or plain local Docker Postgres), auto-creates `rooms`, `participants`, and `queue_items` tables on startup, persists changes in real time, and restores active rooms after server restarts. Falls back cleanly to in-memory if `DATABASE_URL` is unset or unreachable.
- **Web Frontend (`apps/web` — Next.js 15 + React 19 + Tailwind CSS v4)**
  - **Home Page (`/`)**: Create a room (Host) or join an existing room by code (Guest).
  - **Room Page (`/room/[code]`)**:
    - **QR Code Invite Modal** (`QrInviteModal`), **Copy Link**, **TV Display** shortcut, and direct invite-link nickname prompt.
    - **Now Playing (#1)** with **YouTube IFrame Player API** (`YouTubePlayer`):
      - Auto-advance on track end, auto-skip on player error, **SponsorBlock Auto-Trim**, **Host Speaker vs. Synced "Listen Together"** mode (with Guest "Tap to Join & Unmute" overlay, **Audio-Only / Data-Saver** mini-bar toggle, and 5s drift correction), **Song Dedications**, and collapsible **Synced Lyrics / Karaoke View** (`LyricsPanel`).
    - **Tug-of-War Skip Bar** (`SkipTugOfWar`): Vote **Skip** vs. **Keep Playing** with a live consensus progress bar.
    - **Live Floating Emoji Reactions** (`FloatingReactions`): Send reactions (`🔥`, `🎵`, `💃`, `🙌`, `❤️`, `😂`) that animate across everyone's screen and the TV Display.
    - **DJ Karma Leaderboard**: Live Top DJs strip with a crown for `#1`.
    - **Admin Controls & Rules**: Play/Pause, Skip, Queue Lock/Unlock, Playback Mode, Voting Economy (Classic vs. Vibe Tokens), SponsorBlock toggle, room limits, and **End Party**.
    - **Smart Add Song, Search & Playlist Import (`AddSongPanel`)**: Paste any YouTube video URL/ID, search YouTube by keyword, or (as Host) paste a YouTube playlist URL to bulk-import tracks.
    - **Up Next Queue (#2+)**: Classic upvote/downvote or Vibe Token `+1` / `+3` Super-Boost buttons with live re-sorting.
    - **Party Wrapped Modal & Permanent Recap Page (`/room/[code]/wrapped`)**: Shown when the Host ends the party and accessible anytime via a shareable URL backed by PostgreSQL, with Top DJ, Crowd Favorite, full tracklist, one-click **Open All Songs as YouTube Playlist** (no sign-in required), **Copy List**, **Share Recap**, and **JSON Export**.
  - **Home Page (`/`) — Recent Parties & Saved History**: Automatically remembers rooms created/joined in `localStorage`, fetches live status & played counts from PostgreSQL, and lets users rejoin active rooms or view past playlist history without signing in.
  - **TV / Party Display Mode (`/room/[code]/tv`)**:
    - Full-screen ambient display with large Now Playing artwork & progress bar, Top 3 Up Next ticker, Top DJ badge, corner QR code, and live floating emoji reactions.
- **Automated Testing (`vitest`)**
  - Unit tests for `@vibequeue/shared` (URL/playlist parsing, queue sorting, duration formatting, YouTube playlist URL builder) and `RoomStore` (validation, Classic & Token voting, DJ Karma, Tug-of-War Skip, Party Wrapped).
  - Real multi-client HTTP + Socket.IO integration test (`apps/server/src/server.integration.test.ts`).
- **Local Infrastructure (`docker-compose.yml`)**
  - PostgreSQL 16 and Redis 7 containers are configured for optional local development.

### What Is Next (Phase 4 & Production Hardening)
- **Phase 4 (Growth, Scaling & Mobile)**:
  - Redis distributed cache & Socket.IO Redis adapter for horizontal scaling.
  - Spotify link auto-match, AI Vibe Guardrail / Auto-DJ, and PWA installability.
  - Production CI/CD & cloud deployment (Vercel + Render/Railway + Supabase).
  - React Native / Expo mobile companion app.

---

## 2. Project Structure

```text
music-jukebox/
├── apps/
│   ├── server/
│   │   └── src/
│   │       ├── db/postgres.ts            # PostgreSQL pool, auto-schema & hydration
│   │       ├── services/youtube.ts       # YouTube Data API v3 search, details & playlist import
│   │       ├── services/sponsorblock.ts  # SponsorBlock API skip segments + 24h cache
│   │       ├── store/roomStore.ts        # Room, queue, voting, karma, skip & wrapped engine
│   │       ├── server.ts                 # Fastify REST + Socket.IO server factory
│   │       └── index.ts                  # Server entry point
│   └── web/
│       └── src/
│           ├── app/page.tsx              # Home (Create/Join + Recent Parties history)
│           ├── app/room/[code]/page.tsx  # Main Host & Guest room view
│           ├── app/room/[code]/tv/       # Full-screen TV / Party Display mode
│           ├── app/room/[code]/wrapped/  # Permanent shareable Party Wrapped recap page
│           ├── components/               # YouTubePlayer, AddSongPanel, QrInviteModal, SkipTugOfWar, FloatingReactions, PartyWrappedModal
│           └── lib/recentRooms.ts        # Zero-signin localStorage Recent Parties helper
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
- *(Optional, for future DB/cache work)* **Docker Desktop**

### Step 1: Install Dependencies (if not already installed)
From the project root (`g:\Vibe Coding\music-jukebox`):
```powershell
npm install
```

### Step 2: Build the Shared Package (first time or after editing `packages/shared`)
```powershell
npm run build -w @vibequeue/shared
```

### Step 3: Environment Variables (Optional for Local Dev)
Both apps work out of the box with default values (`http://localhost:4000` for server, `http://localhost:3000` for web). If you want to customize ports or keys, copy the example files:

```powershell
Copy-Item apps/server/.env.example apps/server/.env
Copy-Item apps/web/.env.example apps/web/.env.local
```

Default values:
- `apps/server/.env`: `PORT=4000`, `CORS_ORIGIN=http://localhost:3000`, `YOUTUBE_API_KEY=`
- `apps/web/.env.local`: `NEXT_PUBLIC_SERVER_URL=http://localhost:4000`

#### How to Get `YOUTUBE_API_KEY` (Enables In-App YouTube Search & Duration Info)
Pasting YouTube URLs works without an API key, but adding a free YouTube Data API v3 key (10,000 free quota units/day) enables keyword search, duration display, and embeddability/livestream validation:

1. Go to the [Google Cloud Console](https://console.cloud.google.com/) and sign in.
2. Click the project dropdown at the top-left → **New Project** → name it (e.g. `VibeQueue`) → **Create** and select it.
3. Go to **APIs & Services → Library**, search for **YouTube Data API v3**, and click **Enable**.
4. Go to **APIs & Services → Credentials** → click **+ Create Credentials → API key**.
5. Copy the generated key (`AIza...`). *(Recommended: click **Edit API key** → **API restrictions** → restrict it to **YouTube Data API v3** → **Save**.)*
6. Paste it into `apps/server/.env`:
   ```env
   YOUTUBE_API_KEY=AIzaSyYourActualKeyHere
   ```
7. Restart `npm run dev` so the server picks up the key. *(Note: `.env` is gitignored.)*

#### How to Set Up `DATABASE_URL` (PostgreSQL Persistence)
The server automatically connects to PostgreSQL on startup, creates the `rooms`, `participants`, and `queue_items` tables, persists live updates, and restores active rooms across restarts (falling back to in-memory if `DATABASE_URL` is unset).

- **Option A — Cloud PostgreSQL (Supabase / Neon, no Docker needed):**
  Create a free PostgreSQL database on Supabase or Neon, copy the connection string (`postgresql://postgres:<password>@<host>:5432/postgres`), and set `DATABASE_URL=` in `apps/server/.env`. SSL is enabled automatically for remote hosts.
- **Option B — Local Docker Compose:**
  Start Docker Desktop, run `docker compose up -d` from the project root, and use the default `DATABASE_URL` from `apps/server/.env.example`:
  ```env
  DATABASE_URL=postgresql://vibequeue:vibequeue_dev_password@localhost:5432/vibequeue
  ```

Verify the connection at http://localhost:4000/health — it should return `"database": "connected"`.

### Step 4: Start the Development Servers
Run both the backend server and Next.js frontend together from the root directory:
```powershell
npm run dev
```

Or run them in separate terminals:
```powershell
# Terminal 1 — Backend (http://localhost:4000)
npm run dev:server

# Terminal 2 — Frontend (http://localhost:3000)
npm run dev:web
```

Once running:
- **Web App:** http://localhost:3000
- **Backend Health Check:** http://localhost:4000/health

### Step 5: Try It Out Locally
1. Open http://localhost:3000 and click **Create Room** (you are now the **Host**).
2. Copy the generated room code (e.g. `VIBE-XXXX`).
3. Open a second browser or incognito window, go to http://localhost:3000, and **Join Room** with that code as a **Guest**.
4. Search YouTube by song name (if `YOUTUBE_API_KEY` is set) or paste YouTube video URLs / 11-character video IDs in either window, upvote/downvote tracks in the queue, and watch the Up Next order update live and auto-advance across both windows.

---

## 4. Useful Commands

| Command | Description |
| :--- | :--- |
| `npm run dev` | Run both `@vibequeue/server` and `@vibequeue/web` concurrently |
| `npm run dev:server` | Run only the Fastify + Socket.IO server (`tsx watch`) |
| `npm run dev:web` | Run only the Next.js frontend on port 3000 |
| `npm run build` | Build `shared`, `server`, and `web` in order |
| `npm run typecheck` | Type-check all three workspaces |
| `npm test` | Run Vitest unit & Socket.IO integration tests |
| `docker compose up -d` | *(Optional)* Start local PostgreSQL (5432) and Redis (6379) |
| `docker compose down` | *(Optional)* Stop local PostgreSQL and Redis |
