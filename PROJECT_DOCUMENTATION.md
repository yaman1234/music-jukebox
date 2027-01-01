# SongSangai (Social YouTube Jukebox) — Complete Project & SDLC Documentation

> **Product Name:** SongSangai (*"Listen Together on One Shared Queue"*, formerly VibeQueue)  
> **Platform Strategy:** Mobile-First Web App (PWA) + Commercial Smart TV Signage Display  
> **Document Version:** 2.0 *(Deployed on Vercel + Render + Supabase; Phases 1–3 + Personal Playlists, Karaoke Cinema Mode, Full B2B Venue Branding Studio, Staff PIN Lock, Approval Queue, Animated TV Banners & Tailwind v3 Smart TV Compatibility Complete)*  

---

## 1. Project Overview & Vision

### 1.1 Problem Statement
In group settings—parties, road trips, offices, cafes, or online hangouts—music control usually falls to one person ("the aux cord"), leading to friction, repeated interruptions, or people passing a single phone around. Existing YouTube collaborative playlists behave like static ranked lists rather than live queues, require everyone to log into YouTube, and suffer from long non-music intros/outros.

### 1.2 Product Vision
Build a **zero-friction, real-time collaborative YouTube music app** where an **Admin (Host)** creates a room and seeds it with a YouTube playlist, and **Guests** join instantly via a link or QR code (no account required) to:
1. **Add songs** from YouTube into the shared playlist.
2. **Vote on upcoming tracks** so the highest-voted song automatically moves into the **Up Next (#2)** slot.
3. Enjoy standout features that improve on existing jukeboxes: **SponsorBlock non-music auto-trim**, **Vote-Token economy & DJ Karma**, **Dual Playback Modes (Host Speaker vs. Synced Remote)**, and an end-of-session **"Party Wrapped" recap**.

### 1.3 User Roles
| Role | Description | Key Permissions |
| :--- | :--- | :--- |
| **Admin (Host)** | Creates the room and controls the primary playback session. | Create/close room, import YouTube playlist, play/pause/skip, remove any song, lock/unlock queue, configure room rules, kick users, toggle Host vs. Sync mode. |
| **Guest (Participant)** | Joins via link or QR code with a display name (no signup required). | Search/add songs, cast votes (or spend vote tokens), cast skip/keep votes, send live reactions, view queue & Now Playing. |
| **Registered User (Optional)** | Signs in with Google/OAuth (Phase 3+). | Save favorite rooms, keep persistent DJ Karma across sessions, export played history directly to their YouTube account. |

---

## 2. Complete Feature Specification (How Everything Works)

### 2.1 Core Features (MVP)

#### A. Room Creation & Frictionless Joining
- **How it works:**
  1. Admin clicks **Create Room**, enters a room name, and optionally pastes an existing YouTube playlist URL to seed the initial queue.
  2. Server generates a short unique `roomCode` (e.g., `VIBE-4821`), a shareable URL (`/room/VIBE-4821`), and a **QR code**.
  3. Guests scan the QR code or open the link, pick a temporary nickname (stored in `localStorage` with a generated `guestToken` for reconnects), and immediately enter the room over WebSockets.

#### B. YouTube Playlist Import & Song Addition
- **How it works:**
  - **Paste Video URL:** Supports `youtube.com/watch?v=...`, `youtu.be/...`, and `music.youtube.com/watch?v=...`. The backend extracts `videoId` and fetches title, channel, thumbnail, and duration.
  - **Import Playlist URL (Admin):** Extracts `list=...` and fetches up to N tracks (e.g., 50) via YouTube Data API v3 to populate the starting queue.
  - **In-App Search:** Guests type a song name; the backend queries YouTube Data API v3 (with Redis caching to conserve API quota) and returns top 5–8 embeddable music results.
  - **Validation:** Backend rejects non-embeddable videos (`embeddable: false`), livestreams, videos exceeding the room's max duration (default: 10 minutes), and duplicates already sitting in the active queue.

#### C. Dynamic Voting Queue ("Highest Vote Plays Next")
- **How it works:**
  - **Slot #1 (Now Playing):** Locked while playing so votes cannot abruptly interrupt the current song.
  - **Slot #2+ (Up Next Queue):** Continuously sorted in real time using the following deterministic comparator:
    1. `netVotes` **DESC** (highest votes first)
    2. `addedAt` **ASC** (tie-breaker: earlier-added song wins)
  - Whenever any guest votes, the server updates the score, recalculates the sorted queue, and broadcasts `queue:updated` to all connected clients in the room.
  - When Slot #1 finishes (or is skipped), the song at the top of the Up Next list (Slot #2) is popped, promoted to Slot #1, and playback begins automatically.

#### D. Dual Playback & Broadcasting Modes
Audio is **never** streamed through our server (respecting YouTube TOS and keeping hosting costs low). Instead, playback uses the official **YouTube IFrame Player API** in two selectable modes:

1. **Host Speaker Mode (Default — Parties / Cars / Offices):**
   - Only the Admin's device renders the active audio/video YouTube player.
   - Guest devices display a lightweight synced "Now Playing" bar (title, thumbnail, progress timer calculated from server timestamps) and act as remote controls.
2. **Synced "Listen Together" Mode (Remote Friends):**
   - Every client loads the YouTube IFrame Player locally.
   - Server broadcasts lightweight state: `{ videoId, status, startedAtServerMs, offsetSec }`.
   - Clients compute expected position:
     `targetSec = offsetSec + (serverNowMs - startedAtServerMs) / 1000`
   - **Autoplay Handling:** Guests tap a one-time **"Tap to Join & Unmute"** overlay to satisfy browser autoplay policies.
   - **Drift Correction:** A lightweight heartbeat checks drift every 5 seconds; if local playback drifts by `> 1.5s` (e.g., after buffering or an ad), the player seeks smoothly back into sync.

#### E. Admin Moderation & Controls
- Play / Pause / Force Skip / Restart current track.
- Remove any song from the queue or pin a song to Slot #2.
- Toggle **Queue Lock** (view & vote only; no new song additions).
- Set **Fairness Limits** (e.g., max 3 queued songs per guest, max song length 8 min).
- Kick/block disruptive guests by `guestToken` / session ID.

---

### 2.2 Standout Differentiator Features

#### F. SponsorBlock Auto-Trim (Non-Music Intro/Outro Skip)
- **Problem solved:** YouTube music videos often contain 30–60s of talking, logos, or silent credits.
- **How it works:** When a track is queued, the backend queries the public **SponsorBlock API** (`GET /api/skipSegments?videoID=...&category=music_offtopic`) and caches the skip intervals `[start, end]` on the `QueueItem`. During playback, the client player checks `currentTime` against those intervals and automatically jumps past non-music intros and skips to the next song when an outro begins.

#### G. Vote-Token Economy ("Super-Boost") & DJ Karma
- **How it works:**
  - **Classic Mode:** Standard 1 upvote / 1 downvote per user per song.
  - **Token Mode (Optional Room Setting):** Each guest starts with `5 Vibe Tokens` and regenerates `+1 token` every 3 minutes (capped at 10). Guests can spend 1 token for a normal vote or dump multiple tokens to **Super-Boost** a song straight to #2.
  - **DJ Karma:** When a guest's added song receives upvotes or completes without being skipped, they earn **DJ Karma** points. A live **"Top DJ"** crown is displayed on the leaderboard.

#### H. Tug-of-War Skip Bar
- **How it works:** Instead of a one-way vote-to-skip button, guests can vote **Skip** OR **Keep Playing** on the current track.
- **Rule:** Song skips automatically if `(skipVotes - keepVotes) >= ceil(activeUsers * skipThreshold)` (e.g., 40% net skip consensus). A live tug-of-war progress bar animates on the host and guest screens.

#### I. Party / TV Display Mode
- **How it works:** A dedicated `/room/:code/tv` view designed for large screens/projectors: full-screen video or audio-reactive ambient background, large **Now Playing** typography, **Top 3 Up Next** ticker with live vote counts, and a prominent corner **QR code** so anyone walking into the room can join in 3 seconds.

#### J. Multi-Source Link Paste (Spotify → YouTube Auto-Match)
- **How it works:** Guests can paste a Spotify track URL. The backend fetches the track title + artist (via Spotify oEmbed / metadata), searches YouTube for `"{Artist} - {Track} official audio"`, and queues the best embeddable YouTube match automatically.

#### K. End-of-Session "Party Wrapped" & Playlist Export
- **How it works:** When the Admin ends the session, the backend compiles session analytics into a shareable summary card:
  - Total songs played & total listening time
  - **Top DJ** (highest net upvotes earned)
  - **Crowd Favorite** (most upvoted song)
  - **Fastest Skip** (shortest played song)
  - One-click **Export Played Songs** (JSON/text list, or direct YouTube playlist creation for Google-signed-in hosts).

#### L. AI Vibe Guardrail & Auto-DJ Filler (Advanced)
- **How it works:** Admin optionally sets a room vibe prompt (e.g., *"Chill 90s R&B & Lo-Fi"*).
  - **Vibe Check:** Lightweight LLM check scores incoming song titles/genres against the vibe and flags off-vibe troll picks.
  - **Auto-DJ:** When the queue hits 0 remaining songs, the backend automatically queues 2 related tracks based on the room's most-upvoted history so the music never stops.

#### M. Fair Rotation (optional room rule)
- Guests take turns: whoever has waited longest since their last song goes next. Votes choose which of a guest's own songs is used and break ties. Pinned songs stay first; Auto-DJ songs only fill in at the end. Off by default (`settings.fairRotation`).

#### N. Owner Accounts (optional)
- Email + password sign-in. Passwords are hashed with scrypt and session tokens are stored hashed (90 days). There is no password reset yet, because the project has no email service.
- Rooms created while signed in belong to the account; the original creator can also link an existing room. In an owned room guests never become Host automatically, and only the owner can end the room or see analytics. If someone else is hosting, the owner joins as Co-Host and can choose to take over.

#### O. Saved Favourites
- The heart button saves up to 500 songs on the device; the Saved tab re-adds them in any room. Signing in syncs them to the account.

#### P. Venue Analytics
- Busiest hours, top songs and skip rates for the last 7, 30 or 90 days, in the viewer's time zone. A visit is a first join, or a return after at least 30 minutes.

---

## 3. System Architecture & Technical Design

### 3.1 High-Level Architecture

```mermaid
flowchart LR
    subgraph Clients
        H["Admin / Host Browser\n(YouTube IFrame + Controls)"]
        G["Guest Mobile Browsers\n(PWA Remote / Sync Player)"]
        TV["TV / Party Display\n(Full-Screen View + QR)"]
    end

    subgraph Backend["Backend Server (Node.js + TypeScript)"]
        API["REST API\n(Auth, Rooms, Search, Wrapped)"]
        WS["WebSocket Gateway\n(Socket.IO Rooms)"]
        QE["Queue & Voting Engine"]
        SY["Playback Sync Manager"]
    end

    subgraph Data["Data & Cache Layer"]
        PG[("PostgreSQL\n(Rooms, Users, History, Wrapped)")]
        RD[("Redis\n(Live Queues, Votes, Search Cache, Pub/Sub)")]
    end

    subgraph External["External APIs"]
        YT["YouTube Data API v3\n& IFrame Player"]
        SB["SponsorBlock API\n(Non-Music Skip Segments)"]
    end

    H <--> WS
    G <--> WS
    TV <--> WS
    H --> API
    G --> API

    API --> QE
    WS --> QE
    WS --> SY

    QE <--> RD
    API <--> PG
    QE --> PG
    API --> YT
    API --> SB
```

### 3.2 Recommended Tech Stack
| Layer | Technology | Why |
| :--- | :--- | :--- |
| **Frontend (Web + PWA + Smart TV)** | **Next.js 15 (React 19) + TypeScript + Tailwind CSS v3.4** | Mobile-first responsive UI, PWA manifest, and universal Smart TV browser compatibility (Samsung Tizen, LG webOS, Android TV, Fire TV — standard CSS without `@layer`/`oklch`). |
| **Real-Time Transport** | **Socket.IO** | Native room management, automatic reconnection, fallback transport, easy horizontal scaling with Redis adapter. |
| **Backend API** | **Node.js + Fastify (or Express) + TypeScript** | Shared TypeScript types between frontend and backend; clean separation so a future mobile app uses the exact same API. |
| **Primary Database** | **PostgreSQL (with Prisma or Drizzle ORM)** | Reliable relational storage for rooms, users, played history, and Party Wrapped stats. |
| **In-Memory Store / Cache** | **Redis** | Fast real-time queue/vote operations, rate limiting, and caching YouTube search/SponsorBlock responses to protect API quotas. |
| **Media Player** | **YouTube IFrame Player API** | Official, TOS-compliant playback in all modern browsers. |

### 3.3 Core Data Models

```text
Room
├── id (UUID)
├── code (String, unique, e.g. "VIBE-4821")
├── name (String)
├── hostParticipantId (UUID)
├── playbackMode ("HOST_ONLY" | "SYNCED")
├── votingMode ("CLASSIC" | "TOKENS")
├── settings (JSON: maxSongDurationSec, maxSongsPerUser, skipThreshold, queueLocked, sponsorBlockEnabled)
├── status ("ACTIVE" | "ENDED")
└── createdAt / endedAt

Participant
├── id (UUID)
├── roomId (FK -> Room)
├── nickname (String)
├── role ("ADMIN" | "GUEST")
├── guestTokenHash (String, for reconnects)
├── tokensRemaining (Int)
├── karmaScore (Int)
├── isConnected (Boolean)
└── joinedAt

QueueItem
├── id (UUID)
├── roomId (FK -> Room)
├── youtubeVideoId (String)
├── title (String)
├── channelName (String)
├── thumbnailUrl (String)
├── durationSec (Int)
├── skipSegments (JSON: [{ start, end }])   // from SponsorBlock
├── addedByParticipantId (FK -> Participant)
├── status ("QUEUED" | "PLAYING" | "PLAYED" | "SKIPPED" | "REMOVED")
├── netVotes (Int)
├── addedAt (Timestamp)
└── playedAt (Timestamp, nullable)

Vote
├── id (UUID)
├── queueItemId (FK -> QueueItem)
├── participantId (FK -> Participant)
├── weight (Int: +1, -1, or +N tokens)
└── updatedAt (Timestamp)
```

### 3.4 REST & Real-Time WebSocket Contract

#### REST Endpoints (`apps/server`)
| Method & Path | Description |
| :--- | :--- |
| `GET /health` | Server health check + PostgreSQL status (`connected` or `in-memory`). |
| `GET /api/stats` | Global live stats: active rooms, online listeners, total rooms, songs played, starter playlists. |
| `GET /api/rooms` | Lists all live active rooms (hiding unlisted personal playlists and 0-online empty rooms unless `keepActive`). |
| `GET /api/rooms/meta?codes=...` | Batch metadata lookup for Recent Rooms & Personal Playlists on the landing page. |
| `POST /api/rooms` | Creates a new room (with optional PIN & Mood Starter Pack) and returns `{ room, host, hostToken }`. |
| `GET /api/rooms/:code` | Returns room metadata, online count, queued count, and played count (falls back to PostgreSQL for ended rooms). |
| `GET /api/rooms/:code/wrapped` | Returns permanent Party Wrapped summary and played tracklist from memory or PostgreSQL. |
| `GET /api/songs/highlights` | Returns latest 12 recently played songs and top 12 favourite songs (PostgreSQL with in-memory fallback). |
| `GET /api/youtube/search?q=...` | Searches embeddable, non-live YouTube tracks via YouTube Data API v3 (24h cached). |
| `GET /api/lyrics?title=...&channel=...` | Fetches synced LRC or plain lyrics from LRCLIB (free, no API key, 24h cached). |
| `POST /api/auth/signup`, `/login`, `/logout` | Optional accounts. Sign-up and login return `{ account, token }`; send the token as `Authorization: Bearer`. |
| `GET /api/me`, `GET /api/me/rooms` | The signed-in account and the rooms it owns. |
| `POST /api/me/favorites/sync` | Applies `{ add, remove }` and returns the account's full favourites list. |

#### Real-Time WebSocket Events (Socket.IO)

| Direction | Event Name | Payload | Description |
| :--- | :--- | :--- | :--- |
| Client → Server | `room:join` | `{ roomCode, nickname, guestToken? }` | Joins Socket.IO room; returns full `RoomSnapshot` and reconnect token. |
| Client → Server | `queue:add` | `{ roomCode, urlOrId, title?, channelName?, durationSec? }` | Validates video (embeddable, non-live, duration, duplicates), fetches SponsorBlock segments, and queues track. |
| Client → Server | `queue:import_playlist` | `{ roomCode, playlistUrlOrId }` | Admin-only bulk import (up to 25 tracks) from a YouTube playlist URL. |
| Client → Server | `queue:vote` | `{ roomCode, queueItemId, delta }` | Casts Classic upvote/downvote or spends Vibe Tokens (`+1` / `+3` Super-Boost); updates DJ Karma. |
| Client → Server | `queue:remove` | `{ roomCode, queueItemId }` | Removes a track (Host, Co-Host, or original submitter) and moves it to History (`REMOVED`). |
| Client → Server | `queue:pin` | `{ roomCode, queueItemId }` | Host/Co-Host toggle to pin a track straight to `#2` (Up Next). |
| Client → Server | `queue:reorder` | `{ roomCode, orderedItemIds }` | Host/Co-Host drag-and-drop manual queue reordering. |
| Client → Server | `chat:send` | `{ roomCode, text }` | Sends a live room chat message (attached to current song context). |
| Client → Server | `playback:control` | `{ roomCode, action: "play"\|"pause"\|"skip"\|"seek"\|"ended", offsetSec? }` | Admin-only playback control & auto-advance trigger. |
| Client → Server | `playback:skip_vote` | `{ roomCode, choice: "skip" \| "keep" }` | Casts or toggles off a tug-of-war skip/keep vote. |
| Client → Server | `room:update_settings` | `{ roomCode, playbackMode?, votingMode?, settings? }` | Admin-only room rules, Host/Synced mode, Classic/Tokens mode, Queue Lock, and SponsorBlock toggle. |
| Client → Server | `participant:set_role` | `{ roomCode, targetParticipantId, action }` | Admin-only Co-Host promotion/demotion or full Host transfer ("Pass the Mic"). |
| Client → Server | `participant:kick` | `{ roomCode, targetParticipantId }` | Admin-only kick & session-token ban for disruptive guests. |
| Client → Server | `queue:approve` / `queue:reject` | `{ roomCode, queueItemId }` | Host/Co-Host approves a pending guest track into the live queue or rejects it to history. |
| Client → Server | `queue:trigger_autodj` | `{ roomCode }` | Manually triggers Auto-DJ Filler to queue 2 tracks when the queue is empty. |
| Client → Server | `queue:requeue_history` | `{ roomCode }` | Adds all non-active songs from room history back into the queue. |
| Client → Server | `room:set_staff_pin` | `{ roomCode, staffPin }` | Host sets, updates, or clears the Venue Staff PIN (SHA-256 hashed in `rooms.staff_pin_hash`). |
| Client → Server | `room:staff_auth` | `{ roomCode, staffPin, desiredRole }` | Authenticates staff on any device as `ADMIN` or `CO_HOST` (rate-limited: 5 attempts / 60s). |
| Client → Server | `room:end` | `{ roomCode }` | Admin-only session end; compiles and broadcasts Party Wrapped. |
| Client → Server | `room:attach_account` | `{ roomCode, accountToken }` | Sign in or out without rejoining; returns `{ isOwner, canClaimOwnership }`. |
| Client → Server | `room:claim_ownership` | `{ roomCode }` | The room's creator links it to their account. |
| Client → Server | `room:take_host` | `{ roomCode }` | The owner becomes Host; the current Host becomes Co-Host. |
| Client → Server | `room:analytics` | `{ roomCode, rangeDays, timeZone }` | Venue analytics for the owner (or the Host of an unowned room). |
| Client → Server | `reaction:send` | `{ roomCode, emoji }` | Broadcasts floating live emoji reaction. |
| Server → Client | `chat:message` | `{ message }` | Broadcasts user chat messages and live system activity logs. |
| Server → Client | `room:kicked` | `{ reason }` | Notifies and disconnects a kicked participant immediately. |
| Server → Client | `room:mystery_reveal` | `{ trackTitle, addedByNickname, bonusKarma }` | Reveals the Mystery DJ and bonus karma when a track finishes in Blind/Mystery Mode. |
| Server → Client | `room:participants` | `{ participants }` | Updates online roster, Vibe Token balances, and DJ Karma leaderboard. |
| Server → Client | `room:host_status` | `{ hostConnected, graceEndsAtMs? }` | Notifies guests when the host disconnects/reconnects (5-minute grace period). |
| Server → Client | `room:settings_updated` | `{ playbackMode, votingMode, settings }` | Syncs updated room rules and modes to all clients. |
| Server → Client | `queue:updated` | `{ queue }` | Broadcast sorted Up Next list after any add/vote/remove. |
| Server → Client | `playback:updated` | `{ playback, serverNowMs }` | Syncs host/guest players, timestamps, and progress bars. |
| Server → Client | `skip:updated` | `{ skipState }` | Updates live tug-of-war skip bar. |
| Server → Client | `reaction:received` | `{ id, emoji, nickname }` | Triggers floating emoji animation on room & TV screens. |
| Server → Client | `room:ended` | `{ wrapped }` | Notifies all users and displays Party Wrapped + YouTube playlist export. |

### 3.5 Key Edge Cases & Mitigations
- **YouTube Data API Quota Limits (10,000 units/day default):**
  - A search query costs 100 units, while fetching video details costs 1 unit.
  - *Mitigation:* Cache search queries in Redis for 24 hours; support direct URL paste (only 1 unit); debounce search input (500ms); show cached popular tracks.
- **Unplayable / Region-Blocked Videos:**
  - If the host's YouTube IFrame fires `onError` (codes `100`, `101`, `150`), automatically mark the track as `SKIPPED`, notify the room ("Video unavailable — skipping"), and advance to the next highest-voted song.
- **Host Disconnects Accidentally:**
  - Keep the room alive for a 5-minute grace period so the host can refresh/reconnect using their `hostToken`. If they don't return, allow optional host transfer or clean pause.
- **Vote Manipulation / Spam:**
  - Enforce 1 active vote per `(participantId, queueItemId)` in Classic mode; rate-limit `queue:add` and `queue:vote` per IP/socket in Redis.

---

## 4. Software Development Life Cycle (SDLC) Plan

This project follows an **Iterative Agile SDLC** divided into 6 formal stages, with Development broken into 4 incremental delivery phases.

```mermaid
flowchart LR
    S1["1. Planning &\nRequirements"] --> S2["2. System &\nUI/UX Design"]
    S2 --> S3["3. Iterative\nDevelopment\n(Phases 1–4)"]
    S3 --> S4["4. Testing &\nQA"]
    S4 --> S5["5. Deployment &\nDevOps"]
    S5 --> S6["6. Maintenance &\nMonitoring"]
    S6 -.->|"Feedback Loop"| S1
```

### Stage 1: Planning & Requirements Analysis
- Finalize MVP scope vs. post-MVP features (use Section 2 as the baseline SRS).
- Set up Google Cloud Console project and obtain a **YouTube Data API v3** key.
- Define non-functional requirements:
  - Vote-to-broadcast latency: `< 300ms`
  - Support at least `50 concurrent users` per room smoothly
  - Mobile-first Lighthouse usability score `>= 90`

### Stage 2: System Architecture & UI/UX Design
- Create wireframes for 4 core screens:
  1. **Landing / Create or Join Room**
  2. **Host View** (YouTube Player + Controls + Queue + QR Invite Drawer)
  3. **Guest Mobile View** (Now Playing Banner + Up Next Vote Cards + Sticky "Add Song" Search Sheet)
  4. **TV / Party Mode & Party Wrapped Card**
- Finalize PostgreSQL schema (Prisma/Drizzle migrations), REST OpenAPI spec, and Socket.IO TypeScript event contracts.
- Set up monorepo structure (`/apps/web`, `/apps/server`, `/packages/shared-types`).

### Stage 3: Iterative Development (Phases 1–4)

#### Phase 1 — Core MVP (Functional Social Jukebox)
- Room creation, join-by-code/link, and persistent guest session tokens.
- YouTube URL paste + YouTube Data API search with Redis caching.
- Live voting queue with deterministic sorting (`netVotes DESC, addedAt ASC`).
- Host Speaker Mode using YouTube IFrame Player API with auto-advance when a song ends.
- Basic Admin controls (play, pause, skip, remove song, lock queue).

#### Phase 2 — Real-Time Polish & Playback Differentiation
- QR code generator modal for instant room joining.
- Admin **YouTube Playlist URL import** (bulk seed queue).
- **SponsorBlock API integration** for automatic non-music intro/outro skipping.
- **Synced "Listen Together" Mode** (host toggle, server timestamp sync, drift correction, guest "Tap to Unmute" prompt).
- Error recovery (auto-skip unplayable videos, host reconnect grace period).

#### Phase 3 — Gamification, Social & Party Experience
- **Vote-Token Economy ("Super-Boost")** and **DJ Karma** leaderboard.
- **Tug-of-War Skip Bar** (Skip vs. Keep Playing counter-votes).
- Live floating emoji reactions.
- Dedicated **TV / Party Display Mode** (`/room/:code/tv`).
- **End-of-Session "Party Wrapped"** summary card + playlist export.

#### Phase 4 — Growth, Multi-Source & Mobile App
- **Spotify / Apple Music link auto-resolution** to YouTube tracks.
- Optional **AI Vibe Guardrail** & **Auto-DJ Filler**.
- PWA enhancements (installable icon, offline shell, share-target support).
- **Native Mobile App** (React Native / Expo) connecting to the existing REST + Socket.IO backend.

### Stage 4: Testing & Quality Assurance
- **Unit Tests (Vitest/Jest):** Queue sorting tie-breakers, vote-token math, skip threshold calculations, YouTube URL parser, SponsorBlock segment matcher.
- **Integration Tests:** REST endpoints + Socket.IO room lifecycle (2+ simulated clients adding songs and voting concurrently).
- **Real-Device & Cross-Browser QA:**
  - Test iOS Safari and Android Chrome mobile layouts & autoplay restrictions.
  - Test network drop/reconnect behavior on mobile data.
  - Test YouTube IFrame error handling (deleted/non-embeddable videos).
- **Load Testing:** Simulate 50+ concurrent WebSocket users voting in a single room (using Artillery or k6) to verify `< 300ms` broadcast latency.

### Stage 5: Deployment & DevOps
- **CI/CD (GitHub Actions):** Automated lint, typecheck, unit tests, and build verification on every pull request.
- **Hosting (Low-Cost Starter Setup):**
  - Frontend (`Next.js`): **Vercel** or **Cloudflare Pages**
  - Backend (`Node.js + Socket.IO`): **Render**, **Railway**, or **Fly.io** (must support persistent WebSockets)
  - Database & Cache: **Supabase / Neon** (PostgreSQL) + **Upstash** (Redis)
- **Observability:** Structured backend logging (Pino), error tracking (Sentry), and YouTube API quota usage alerts.

### Stage 6: Maintenance & Post-Launch Iteration
- Monitor YouTube API quota consumption and tune Redis cache TTLs.
- Gather real user feedback from test parties/hangouts (e.g., optimal token refill rate, skip threshold tuning).
- Security patches, dependency updates, and iterative rollout of Phase 4 features.

---

## 5. Milestones & Roadmap

| Milestone | SDLC Phase | Status | Key Deliverables | Definition of Done (Exit Criteria) |
| :--- | :--- | :--- | :--- | :--- |
| **M1: Blueprint Ready** | Planning & Design | **Done** | SRS finalized, DB schema, Socket.IO contract, monorepo scaffold, YouTube API key active. | Repo builds cleanly; DB tables auto-create; all event types shared in `/packages/shared`. |
| **M2: Alpha Core** | Dev — Phase 1 | **Done** | Create/join rooms, add YouTube URLs/search, real-time voting queue, Host YouTube IFrame Player auto-advance, Admin controls. | 2+ browsers can join a room, add songs, vote a song into #2, and watch it play next automatically. |
| **M3: Beta Playback** | Dev — Phase 2 | **Done** | QR code invites, playlist import, SponsorBlock auto-trim, Synced Listen-Together mode, error auto-skip, 5m host reconnect grace period. | Playlist imports cleanly; non-music intros auto-skip; remote devices stay within 1.5s sync. |
| **M4: Feature Complete (v1)** | Dev — Phase 3 | **Done** | Vote tokens, DJ Karma, Tug-of-War skip bar, live reactions, TV Display mode (`/tv`), Party Wrapped (`/wrapped`), Recent Parties history, one-click YouTube playlist export, PostgreSQL persistence. | Full end-to-end party session runs smoothly from QR join to persistent Party Wrapped summary. |
| **M5: QA & Hardening** | Testing & QA | **Done** | 21 Vitest unit + multi-client Socket.IO integration tests, mobile-first room UI/UX, Host moderation (kick/pin/seek/reorder), ghost room cleanup, and live Supabase SQL verification. | All automated tests pass; typechecks green across all workspaces. |
| **M6: Public Launch (v1.0)** | Deployment | **Done** | Deployed Backend on Render (`music-jukebox.onrender.com`), Frontend on Vercel, and PostgreSQL on Supabase (IPv4 Session Pooler). | Live public URLs connected end-to-end with real-time WebSockets and persistent DB. |
| **M6.5: Venue Mode & Personal Playlists (v2.0)** | Commercial & UX Expansion | **Done** | Rebranded to **SongSangai**, Personal Playlists (custom codes, unlisted, loop), Karaoke Cinema Mode, Staff PIN Venue Lock, Staff Approval Queue, Venue Branding Studio (4 themes, custom hex, photo promos, 8s interstitials, 4 animated banners, rotating review QR), Branded Customer Phone Room, Themed Printable Table Tent QR, Tailwind v3 Smart TV compatibility, and radio-safe background tab handling. | Full B2B venue signage & personal playlist workflows verified across laptop, phone, and Smart TV browsers with 25 passing tests. |
| **M7: Smart & Multi-Source** | Dev — Phase 4 | **Planned** | Redis distributed cache / Socket.IO adapter, Spotify link auto-match, AI Vibe Check. | Pasting a Spotify track URL queues the matching YouTube song seamlessly; multi-instance horizontal scaling. |
| **M8: Billing & Native Companion** | Dev — Phase 4 | **Planned** | Venue Pro subscription billing (eSewa/Khalti/Stripe) and optional native companion app. | Paid Venue Pro tiers unlock white-label signage & analytics. |

---

## 6. Repository Structure

```text
music-jukebox/
├── apps/
│   ├── web/                          # Next.js 15 + Tailwind v4 (Home, Room, TV Mode, Wrapped)
│   │   └── src/
│   │       ├── app/
│   │       │   ├── page.tsx          # Create/Join + Recent Parties history
│   │       │   └── room/[code]/
│   │       │       ├── page.tsx      # Host & Guest live room
│   │       │       ├── tv/page.tsx   # Full-screen TV / Party Display
│   │       │       └── wrapped/      # Permanent shareable Party Wrapped recap
│   │       ├── components/           # YouTubePlayer, AddSongPanel, QrInviteModal, SkipTugOfWar, FloatingReactions, PartyWrappedModal
│   │       └── lib/recentRooms.ts    # Zero-signin localStorage history
│   └── server/                       # Node.js + Fastify + Socket.IO + pg
│       └── src/
│           ├── db/postgres.ts        # PostgreSQL persistence & auto-schema
│           ├── services/             # youtube.ts & sponsorblock.ts
│           ├── store/                # roomStore.ts + unit tests
│           ├── server.ts             # Fastify + Socket.IO factory + integration tests
│           └── index.ts              # Server entrypoint
├── packages/
│   └── shared/                       # Shared TypeScript interfaces, Socket events, YouTube helpers + tests
├── docker-compose.yml                # Optional local PostgreSQL + Redis
├── PROJECT_DOCUMENTATION.md          # Complete architecture & SDLC spec
├── guide.md                          # Quick-start status & run guide
└── package.json                      # Workspace root (npm workspaces + Vitest)
```
