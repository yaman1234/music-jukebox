# VibeQueue — Project Status & Run Guide

## 1. Where the Project Is At

The project has completed **Phase 1 (Core MVP)**, **Phase 2 (Beta Playback)**, and **Phase 3 (Gamification, Social & Party Experience — M4: Feature Complete v1)** from [PROJECT_DOCUMENTATION.md](./PROJECT_DOCUMENTATION.md).

A full working end-to-end social jukebox is built as an npm workspaces monorepo (`@vibequeue/shared`, `@vibequeue/server`, `@vibequeue/web`).

### What Is Built & Working Now
- **Monorepo & Shared Types (`packages/shared`)**
  - Shared TypeScript interfaces for rooms, participants, queue items, playback state, YouTube search results, SponsorBlock skip segments, skip votes, Party Wrapped, Socket.IO event contracts, YouTube video & playlist ID parsers, duration formatter, and deterministic queue sorting (`netVotes DESC`, `addedAt ASC`).
- **Backend Server (`apps/server` — Fastify + Socket.IO)**
  - REST endpoints: `GET /health`, `POST /api/rooms`, `GET /api/rooms/:code`, `GET /api/youtube/search?q=...`.
  - Real-time Socket.IO handlers: `room:join`, `queue:add`, `queue:import_playlist`, `queue:vote`, `queue:remove`, `playback:control`, `playback:skip_vote`, `room:update_settings`, `room:end`, and `reaction:send`.
  - **YouTube Service (`apps/server/src/services/youtube.ts`)**:
    - Keyword search & bulk playlist import (up to 25 tracks) via YouTube Data API v3 (when `YOUTUBE_API_KEY` is set) with 24-hour TTL caching.
    - Video metadata & validation: rejects non-embeddable videos, livestreams, duplicates, and tracks exceeding the room's max duration; falls back to YouTube oEmbed when `YOUTUBE_API_KEY` is not configured.
  - **SponsorBlock Service (`apps/server/src/services/sponsorblock.ts`)**:
    - Queries the public SponsorBlock API (`music_offtopic`, `intro`, `outro`) with 24-hour caching and attaches skip intervals to queued tracks.
  - **Gamification & Session Lifecycle**:
    - **Vote-Token Economy**: `TOKENS` mode deducts Vibe Tokens for `+1` votes or `+3` Super-Boosts and automatically refills `+1` token every 3 minutes (capped at 10).
    - **DJ Karma**: Awards karma to song submitters on upvotes/boosts and `+5` completion karma when tracks play through cleanly.
    - **Host Reconnect Grace Period**: Keeps rooms alive for 5 minutes if the Host disconnects accidentally and broadcasts `room:host_status`.
  - **In-memory `RoomStore`** (rooms live in memory; PostgreSQL and Redis persistence can be wired up when ready).
- **Web Frontend (`apps/web` — Next.js 15 + React 19 + Tailwind CSS v4)**
  - **Home Page (`/`)**: Create a room (Host) or join an existing room by code (Guest).
  - **Room Page (`/room/[code]`)**:
    - **QR Code Invite Modal** (`QrInviteModal`), **Copy Link**, **TV Display** shortcut, and direct invite-link nickname prompt.
    - **Now Playing (#1)** with **YouTube IFrame Player API** (`YouTubePlayer`):
      - Auto-advance on track end, auto-skip on player error, **SponsorBlock Auto-Trim**, and **Host Speaker vs. Synced "Listen Together"** mode (with Guest "Tap to Join & Unmute" overlay + 5s drift correction).
    - **Tug-of-War Skip Bar** (`SkipTugOfWar`): Vote **Skip** vs. **Keep Playing** with a live consensus progress bar.
    - **Live Floating Emoji Reactions** (`FloatingReactions`): Send reactions (`🔥`, `🎵`, `💃`, `🙌`, `❤️`, `😂`) that animate across everyone's screen and the TV Display.
    - **DJ Karma Leaderboard**: Live Top DJs strip with a crown for `#1`.
    - **Admin Controls & Rules**: Play/Pause, Skip, Queue Lock/Unlock, Playback Mode, Voting Economy (Classic vs. Vibe Tokens), SponsorBlock toggle, room limits, and **End Party**.
    - **Smart Add Song, Search & Playlist Import (`AddSongPanel`)**: Paste any YouTube video URL/ID, search YouTube by keyword, or (as Host) paste a YouTube playlist URL to bulk-import tracks.
    - **Up Next Queue (#2+)**: Classic upvote/downvote or Vibe Token `+1` / `+3` Super-Boost buttons with live re-sorting.
    - **Party Wrapped Modal** (`PartyWrappedModal`): Shown to all participants when the Host ends the party, with Top DJ, Crowd Favorite, full played tracklist, **Copy Playlist**, and **JSON Export**.
  - **TV / Party Display Mode (`/room/[code]/tv`)**:
    - Full-screen ambient display with large Now Playing artwork & progress bar, Top 3 Up Next ticker, Top DJ badge, corner QR code, and live floating emoji reactions.
- **Local Infrastructure (`docker-compose.yml`)**
  - PostgreSQL 16 and Redis 7 containers are configured and ready for when database persistence & distributed caching are wired up.

### What Is Next (Phase 4 & QA)
- **Phase 4 (Growth, Persistence & Mobile)**:
  - Wire up PostgreSQL + Redis persistence, Spotify link auto-match, AI Vibe Guardrail / Auto-DJ, PWA installability, automated tests (unit + Socket.IO integration), and React Native / Expo mobile companion app.

---

## 2. Project Structure

```text
music-jukebox/
├── apps/
│   ├── server/          # Fastify + Socket.IO backend (port 4000)
│   └── web/             # Next.js 15 frontend (port 3000)
├── packages/
│   └── shared/          # Shared TypeScript types, events & YouTube helpers
├── docker-compose.yml   # Local PostgreSQL & Redis (optional for now)
├── package.json         # Root npm workspaces & scripts
├── PROJECT_DOCUMENTATION.md
└── guide.md             # This file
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
| `docker compose up -d` | *(Optional)* Start local PostgreSQL (5432) and Redis (6379) |
| `docker compose down` | *(Optional)* Stop local PostgreSQL and Redis |
