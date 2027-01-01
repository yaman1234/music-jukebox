import crypto from "node:crypto";
import Fastify, { type FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import { Server as SocketIOServer } from "socket.io";
import { MOOD_PRESETS, type ClientToServerEvents, type ServerToClientEvents } from "@vibequeue/shared";
import { RoomStore } from "./store/roomStore.js";
import { searchYouTube } from "./services/youtube.js";
import { fetchLyrics } from "./services/lyrics.js";
import { getAutoDjRecommendations } from "./services/autodj.js";
import { AccountService, MemoryAccountRepository } from "./services/accounts.js";
import { registerAccountRoutes, readBearerToken } from "./routes/accounts.js";
import { PostgresAccountRepository } from "./db/accountRepository.js";
import { PostgresPersistence } from "./db/postgres.js";

export interface CreateServerOptions {
  corsOrigin?: string;
  logger?: boolean;
  useDatabase?: boolean;
}

export async function createVibeQueueServer(options: CreateServerOptions = {}): Promise<{
  app: FastifyInstance;
  io: SocketIOServer<ClientToServerEvents, ServerToClientEvents>;
  store: RoomStore;
  db: PostgresPersistence;
  close: () => Promise<void>;
}> {
  const corsOrigin = options.corsOrigin ?? process.env.CORS_ORIGIN ?? "http://localhost:3000";
  const allowedOrigins = corsOrigin
    .split(",")
    .map((o) => o.trim().replace(/\/+$/, ""))
    .filter(Boolean);
  const app = Fastify({ logger: options.logger ?? true });

  const db = new PostgresPersistence();
  let dbError: string | undefined;
  if (options.useDatabase !== false) {
    const dbStatus = await db.init();
    if (dbStatus.connected) {
      app.log.info("Connected to PostgreSQL and verified schema");
    } else {
      dbError = dbStatus.error;
      app.log.warn(`PostgreSQL unavailable (${dbStatus.error ?? "not configured"}) — running in-memory only`);
    }
  }

  const store = new RoomStore(db);
  const pool = db.getPool();
  const accounts = new AccountService(
    pool ? new PostgresAccountRepository(pool) : new MemoryAccountRepository()
  );
  /** A failed lookup must never stop someone from joining or creating a room */
  const findAccountId = async (token: unknown): Promise<string | undefined> => {
    try {
      return (await accounts.resolve(token))?.id;
    } catch (err) {
      app.log.error(err, "Account lookup failed");
      return undefined;
    }
  };
  if (db.enabled) {
    const restored = await store.hydrateFromDatabase();
    if (restored > 0) {
      app.log.info(`Restored ${restored} active room(s) from PostgreSQL`);
    }
  }

  await app.register(cors, {
    origin: allowedOrigins,
    credentials: true,
  });

  registerAccountRoutes(app, accounts, store, db);

  // REST Endpoints
  app.get("/health", async () => ({
    status: "ok",
    database: db.enabled ? "connected" : "in-memory",
    ...(db.enabled ? {} : { databaseError: dbError }),
    timestamp: new Date().toISOString(),
  }));

  app.get("/api/stats", async () => {
    const live = store.getLiveStats();
    const dbStats = await db.getGlobalStats();
    return {
      activeRooms: live.activeRooms,
      onlineListeners: live.onlineListeners,
      totalRooms: Math.max(live.totalRoomsInMemory, dbStats?.totalRooms ?? 0),
      songsPlayed: Math.max(live.memorySongsPlayed, dbStats?.totalSongsPlayed ?? 0),
      availablePlaylists: MOOD_PRESETS.length,
    };
  });

  app.get("/api/rooms", async () => ({
    rooms: store.listActiveRooms(),
  }));

  app.get("/api/songs/highlights", async () => {
    const fromDb = await db.getSongHighlights(12);
    if (fromDb) return fromDb;
    return store.getSongHighlightsInMemory(12);
  });

  app.post<{
    Body: {
      roomName?: string;
      hostNickname?: string;
      passcode?: string;
      moodPresetId?: string;
      customCode?: string;
      isPersonal?: boolean;
    };
  }>("/api/rooms", async (req, reply) => {
    const {
      roomName = "Party Room",
      hostNickname = "Host",
      passcode,
      moodPresetId,
      customCode,
      isPersonal,
    } = req.body ?? {};

    if (customCode?.trim()) {
      const normalized = customCode
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9-]+/g, "-")
        .replace(/^-+|-+$/g, "");
      if (normalized.length < 3 || normalized.length > 20) {
        return reply
          .code(400)
          .send({ error: "Custom room code must be 3 to 20 letters, numbers, or hyphens." });
      }
      if (store.getRoom(normalized) || (await db.loadRoomByCode(normalized))) {
        return reply
          .code(409)
          .send({ error: `Room code "${normalized}" is already taken — try another name.` });
      }
    }

    const ownerAccountId = await findAccountId(readBearerToken(req));

    try {
      const { room, host, hostToken } = store.createRoom(roomName, hostNickname, {
        passcode,
        moodPresetId,
        customCode,
        isPersonal,
        ownerAccountId,
      });
      return reply.code(201).send({ room, host, hostToken });
    } catch (err) {
      return reply
        .code(400)
        .send({ error: err instanceof Error ? err.message : "Failed to create room" });
    }
  });

  // Batch metadata lookup for Home screen Recent Parties (eliminates N+1 requests)
  app.get<{ Querystring: { codes?: string } }>("/api/rooms/meta", async (req) => {
    const raw = req.query.codes ?? "";
    const codes = [...new Set(raw.split(",").map((c) => c.trim().toUpperCase()).filter(Boolean))].slice(
      0,
      20
    );
    const meta: Record<
      string,
      { status: "ACTIVE" | "ENDED"; playedCount: number; queueLength: number; isPersonal: boolean }
    > = {};

    await Promise.all(
      codes.map(async (code) => {
        const state = store.getRoom(code);
        if (state) {
          const playedInHistory = state.history.filter(
            (t) => t.status === "PLAYED" || t.status === "SKIPPED"
          ).length;
          meta[code] = {
            status: state.room.status,
            playedCount: playedInHistory + (state.playback.nowPlaying ? 1 : 0),
            queueLength: state.queue.length,
            isPersonal: Boolean(state.room.settings.unlisted),
          };
          return;
        }
        const fromDb = await db.loadRoomByCode(code);
        if (fromDb) {
          meta[code] = {
            status: fromDb.room.status,
            playedCount: fromDb.items.filter(
              (i) => i.status === "PLAYED" || i.status === "SKIPPED" || i.status === "PLAYING"
            ).length,
            queueLength: fromDb.items.filter((i) => i.status === "QUEUED").length,
            isPersonal: Boolean(fromDb.room.settings.unlisted),
          };
        }
      })
    );

    return { meta };
  });

  app.get<{ Params: { code: string } }>("/api/rooms/:code", async (req, reply) => {
    const state = store.getRoom(req.params.code);
    if (state) {
      const playedInHistory = state.history.filter(
        (t) => t.status === "PLAYED" || t.status === "SKIPPED"
      ).length;
      return {
        room: state.room,
        participantCount: [...state.participants.values()].filter((p) => p.isConnected).length,
        queueLength: state.queue.length,
        playedCount: playedInHistory + (state.playback.nowPlaying ? 1 : 0),
      };
    }

    const fromDb = await db.loadRoomByCode(req.params.code);
    if (!fromDb) return reply.code(404).send({ error: "Room not found" });
    return {
      room: fromDb.room,
      participantCount: 0,
      queueLength: fromDb.items.filter((i) => i.status === "QUEUED").length,
      playedCount: fromDb.items.filter(
        (i) => i.status === "PLAYED" || i.status === "SKIPPED" || i.status === "PLAYING"
      ).length,
    };
  });

  app.get<{ Params: { code: string } }>("/api/rooms/:code/wrapped", async (req, reply) => {
    const data = await store.getWrappedSummary(req.params.code);
    if (!data) return reply.code(404).send({ error: "Room not found" });
    return data;
  });

  app.get<{ Params: { code: string } }>("/api/rooms/:code/suggestions", async (req, reply) => {
    const state = store.getRoom(req.params.code);
    if (!state) return reply.code(404).send({ error: "Room not found" });
    const s = state.room.settings;
    const picks = await getAutoDjRecommendations({
      history: state.history,
      queue: state.queue,
      nowPlaying: state.playback.nowPlaying,
      maxSongDurationSec: s.maxSongDurationSec,
      language: s.autoDjLanguage,
      genre: s.autoDjGenre,
      artists: s.autoDjArtists,
      count: 8,
    });
    const prefParts = [s.autoDjLanguage, s.autoDjGenre, s.autoDjArtists]
      .map((v) => (v ?? "").trim())
      .filter(Boolean);
    const label =
      prefParts.length > 0 ? `Auto-DJ: ${prefParts.slice(0, 2).join(" · ")}` : "Suggested for this room";
    return reply.send({
      suggestions: picks.map((p) => ({
        videoId: p.videoId,
        title: p.title,
        channelName: p.channelName,
        thumbnailUrl: p.thumbnailUrl,
        durationSec: p.durationSec,
      })),
      label,
    });
  });

  app.get<{ Querystring: { q?: string } }>("/api/youtube/search", async (req, reply) => {
    const q = req.query.q?.trim() ?? "";
    if (!q) {
      return reply.send({
        results: [],
        apiKeyConfigured: Boolean(process.env.YOUTUBE_API_KEY?.trim()),
        cached: false,
      });
    }
    const result = await searchYouTube(q);
    return reply.send(result);
  });

  app.get<{ Querystring: { title?: string; channel?: string } }>("/api/lyrics", async (req, reply) => {
    const title = req.query.title?.trim() ?? "";
    if (!title) return reply.send({ found: false });
    const result = await fetchLyrics(title, req.query.channel?.trim());
    return reply.send(result);
  });

  // Socket.IO Server attached to Fastify's HTTP server
  const io = new SocketIOServer<ClientToServerEvents, ServerToClientEvents>(app.server, {
    cors: {
      origin: allowedOrigins,
      credentials: true,
    },
  });

  const emitActivity = (code: string, text: string) => {
    const msg = store.addSystemMessage(code, text);
    if (msg) {
      io.to(code).emit("chat:message", { message: msg });
    }
  };

  const triggerAutoDj = (code: string) => {
    void store
      .fillWithAutoDj(code)
      .then((filled) => {
        if (!filled) return;
        io.to(code).emit("queue:updated", { queue: store.getClientQueue(filled.state) });
        emitActivity(
          code,
          `🤖 Auto-DJ queued ${filled.added.length} related ${filled.added.length === 1 ? "track" : "tracks"}`
        );
        if (filled.startedPlaying) {
          io.to(code).emit("playback:updated", {
            playback: store.getClientPlayback(filled.state),
            serverNowMs: Date.now(),
          });
          io.to(code).emit("skip:updated", { skipState: store.getSkipState(filled.state) });
        }
      })
      .catch((err) => {
        app.log.error(err, `Auto-DJ failed for room ${code}`);
      });
  };

  // Track ALL active socket IDs per participant so multi-tab / refresh / reconnect never falsely marks a user offline
  const participantSockets = new Map<string, Set<string>>();

  const addParticipantSocket = (participantId: string, socketId: string) => {
    let set = participantSockets.get(participantId);
    if (!set) {
      set = new Set();
      participantSockets.set(participantId, set);
    }
    set.add(socketId);
  };

  const removeParticipantSocket = (participantId: string, socketId: string): number => {
    const set = participantSockets.get(participantId);
    if (!set) return 0;
    set.delete(socketId);
    if (set.size === 0) {
      participantSockets.delete(participantId);
      return 0;
    }
    return set.size;
  };

  io.on("connection", (socket) => {
    let activeRoomCode: string | null = null;
    let activeParticipantId: string | null = null;

    socket.on("room:join", async ({ roomCode, nickname, guestToken, passcode, accountToken }, ack) => {
      const code = roomCode.toUpperCase();
      const [accountId] = await Promise.all([
        findAccountId(accountToken),
        store.ensureRoomLoaded(code),
      ]);
      const res = store.joinRoom(code, nickname, guestToken, passcode, accountId);
      if ("error" in res) {
        ack({ ok: false, error: res.error });
        return;
      }

      activeRoomCode = code;
      activeParticipantId = res.participant.id;
      addParticipantSocket(res.participant.id, socket.id);
      socket.join(code);

      const snapshot = store.getSnapshot(res.state, res.participant);
      ack({ ok: true, data: { snapshot, guestToken: res.guestToken } });

      io.to(code).emit("room:participants", {
        participants: [...res.state.participants.values()],
      });
      if (res.advancedOnReturn) {
        io.to(code).emit("playback:updated", {
          playback: store.getClientPlayback(res.state),
          serverNowMs: Date.now(),
        });
        io.to(code).emit("queue:updated", {
          queue: store.getClientQueue(res.state),
          history: store.getClientHistory(res.state),
        });
        io.to(code).emit("skip:updated", { skipState: store.getSkipState(res.state) });
        if (res.advancedOnReturn.mysteryReveal) {
          io.to(code).emit("room:mystery_reveal", res.advancedOnReturn.mysteryReveal);
        }
        if (res.advancedOnReturn.needsAutoDj) {
          triggerAutoDj(code);
        }
      }
      if (res.participant.nickname !== "TV Display") {
        emitActivity(code, `👋 ${res.participant.nickname} joined the room`);
      }
      if (res.reclaimedHost) {
        io.to(code).emit("room:host_status", {
          hostConnected: true,
          transferredToNickname: res.participant.nickname,
        });
        emitActivity(code, `👑 ${res.participant.nickname} returned and reclaimed Host`);
      } else if (res.autoClaimedHost) {
        io.to(code).emit("room:host_status", {
          hostConnected: true,
          transferredToNickname: res.participant.nickname,
        });
        emitActivity(code, `👑 ${res.participant.nickname} automatically became the Host`);
      } else if (res.participant.role === "ADMIN") {
        io.to(code).emit("room:host_status", { hostConnected: true });
      }
    });

    socket.on("queue:add", async ({ roomCode, urlOrId, title, channelName, durationSec, dedication }, ack) => {
      if (!activeParticipantId) {
        ack({ ok: false, error: "Join the room first" });
        return;
      }
      const code = roomCode.toUpperCase();
      const res = await store.addSong(code, activeParticipantId, urlOrId, {
        title,
        channelName,
        durationSec,
        dedication,
      });
      if ("error" in res) {
        ack({ ok: false, error: res.error });
        return;
      }

      ack({
        ok: true,
        data: { item: res.item, pendingApproval: res.pendingApproval },
      });
      io.to(code).emit("queue:updated", {
        queue: store.getClientQueue(res.state),
        pendingQueue: store.getClientPendingQueue(res.state),
      });
      const actorName = res.state.room.settings.mysteryMode
        ? "Mystery DJ"
        : res.item.addedByNickname;
      if (res.pendingApproval) {
        emitActivity(code, `⏳ ${actorName} requested "${res.item.title}" (pending approval)`);
      } else {
        emitActivity(code, `🎵 ${actorName} added "${res.item.title}"`);
      }

      if (res.startedPlaying) {
        io.to(code).emit("playback:updated", {
          playback: store.getClientPlayback(res.state),
          serverNowMs: Date.now(),
        });
        io.to(code).emit("skip:updated", { skipState: store.getSkipState(res.state) });
        if (res.state.room.settings.autoDjEnabled && res.state.queue.length === 0) {
          triggerAutoDj(code);
        }
      }
    });

    socket.on("queue:import_playlist", async ({ roomCode, playlistUrlOrId }, ack) => {
      if (!activeParticipantId) {
        ack({ ok: false, error: "Join the room first" });
        return;
      }
      const code = roomCode.toUpperCase();
      const res = await store.importPlaylist(code, activeParticipantId, playlistUrlOrId);
      if ("error" in res) {
        ack({ ok: false, error: res.error });
        return;
      }

      ack({ ok: true, data: { addedCount: res.addedCount, skippedCount: res.skippedCount } });
      io.to(code).emit("queue:updated", { queue: store.getClientQueue(res.state) });
      const importer = res.state.participants.get(activeParticipantId)?.nickname ?? "Host";
      emitActivity(code, `📀 ${importer} imported ${res.addedCount} songs from a playlist`);
      if (res.startedPlaying) {
        io.to(code).emit("playback:updated", {
          playback: store.getClientPlayback(res.state),
          serverNowMs: Date.now(),
        });
        io.to(code).emit("skip:updated", { skipState: store.getSkipState(res.state) });
        if (res.state.room.settings.autoDjEnabled && res.state.queue.length === 0) {
          triggerAutoDj(code);
        }
      }
    });

    socket.on("queue:vote", ({ roomCode, queueItemId, delta }, ack) => {
      if (!activeParticipantId) {
        ack({ ok: false, error: "Join the room first" });
        return;
      }
      const code = roomCode.toUpperCase();
      const res = store.voteSong(code, activeParticipantId, queueItemId, delta);
      if ("error" in res) {
        ack({ ok: false, error: res.error });
        return;
      }

      ack({ ok: true });
      io.to(code).emit("queue:updated", { queue: store.getClientQueue(res.state) });
      if (res.participantsChanged) {
        io.to(code).emit("room:participants", {
          participants: [...res.state.participants.values()],
        });
      }
    });

    socket.on("queue:remove", ({ roomCode, queueItemId }, ack) => {
      if (!activeParticipantId) {
        ack({ ok: false, error: "Join the room first" });
        return;
      }
      const code = roomCode.toUpperCase();
      const res = store.removeSong(code, activeParticipantId, queueItemId);
      if ("error" in res) {
        ack({ ok: false, error: res.error });
        return;
      }

      ack({ ok: true });
      io.to(code).emit("queue:updated", {
        queue: store.getClientQueue(res.state),
        history: store.getClientHistory(res.state),
      });
      const remover = res.state.participants.get(activeParticipantId)?.nickname ?? "Host";
      emitActivity(code, `🗑️ ${remover} removed "${res.removedItem.title}"`);
      if (res.state.room.settings.autoDjEnabled && res.state.queue.length === 0) {
        triggerAutoDj(code);
      }
    });

    socket.on("queue:pin", ({ roomCode, queueItemId }, ack) => {
      if (!activeParticipantId) {
        ack({ ok: false, error: "Join the room first" });
        return;
      }
      const code = roomCode.toUpperCase();
      const res = store.pinSong(code, activeParticipantId, queueItemId);
      if ("error" in res) {
        ack({ ok: false, error: res.error });
        return;
      }

      ack({ ok: true });
      io.to(code).emit("queue:updated", { queue: store.getClientQueue(res.state) });
      const pinner = res.state.participants.get(activeParticipantId)?.nickname ?? "Host";
      emitActivity(
        code,
        res.pinned
          ? `📌 ${pinner} pinned "${res.item.title}" to #2`
          : `📌 ${pinner} unpinned "${res.item.title}"`
      );
    });

    socket.on("queue:reorder", ({ roomCode, orderedItemIds }, ack) => {
      if (!activeParticipantId) {
        ack({ ok: false, error: "Join the room first" });
        return;
      }
      const code = roomCode.toUpperCase();
      const res = store.reorderQueue(code, activeParticipantId, orderedItemIds);
      if ("error" in res) {
        ack({ ok: false, error: res.error });
        return;
      }

      ack({ ok: true });
      io.to(code).emit("queue:updated", { queue: store.getClientQueue(res.state) });
      const mover = res.state.participants.get(activeParticipantId)?.nickname ?? "Host";
      emitActivity(code, `↕️ ${mover} reordered the Up Next queue`);
    });

    socket.on("queue:trigger_autodj", async ({ roomCode }, ack) => {
      if (!activeParticipantId) {
        ack({ ok: false, error: "Join the room first" });
        return;
      }
      const code = roomCode.toUpperCase();
      const state = store.getRoom(code);
      if (!state) {
        ack({ ok: false, error: "Room not found" });
        return;
      }
      const participant = state.participants.get(activeParticipantId);
      const isMod = participant?.role === "ADMIN" || participant?.role === "CO_HOST";
      if (state.room.settings.queueLocked && !isMod) {
        ack({ ok: false, error: "Queue is currently locked by the host" });
        return;
      }
      if (!isMod && state.queue.length > 0) {
        ack({ ok: false, error: "Queue already has upcoming songs" });
        return;
      }

      const filled = await store.fillWithAutoDj(code, { force: true });
      if (!filled || filled.added.length === 0) {
        ack({ ok: false, error: "Could not find Auto-DJ tracks right now" });
        return;
      }

      ack({ ok: true, data: { addedCount: filled.added.length } });
      io.to(code).emit("queue:updated", { queue: store.getClientQueue(filled.state) });
      emitActivity(
        code,
        `🤖 Auto-DJ queued ${filled.added.length} related ${filled.added.length === 1 ? "track" : "tracks"}`
      );
      if (filled.startedPlaying) {
        io.to(code).emit("playback:updated", {
          playback: store.getClientPlayback(filled.state),
          serverNowMs: Date.now(),
        });
        io.to(code).emit("skip:updated", { skipState: store.getSkipState(filled.state) });
      }
    });

    socket.on("queue:requeue_history", ({ roomCode }, ack) => {
      if (!activeParticipantId) {
        ack({ ok: false, error: "Join the room first" });
        return;
      }
      const code = roomCode.toUpperCase();
      const res = store.requeueHistory(code, activeParticipantId);
      if ("error" in res) {
        ack({ ok: false, error: res.error });
        return;
      }

      ack({ ok: true, data: { addedCount: res.addedCount, skippedCount: res.skippedCount } });
      io.to(code).emit("queue:updated", { queue: store.getClientQueue(res.state) });
      const actor = res.state.participants.get(activeParticipantId)?.nickname ?? "Guest";
      emitActivity(
        code,
        `🔁 ${actor} re-queued ${res.addedCount} ${res.addedCount === 1 ? "song" : "songs"} from history`
      );
      if (res.startedPlaying) {
        io.to(code).emit("playback:updated", {
          playback: store.getClientPlayback(res.state),
          serverNowMs: Date.now(),
        });
        io.to(code).emit("skip:updated", { skipState: store.getSkipState(res.state) });
      }
    });

    socket.on("queue:approve", ({ roomCode, queueItemId }, ack) => {
      if (!activeParticipantId) {
        ack({ ok: false, error: "Join the room first" });
        return;
      }
      const code = roomCode.toUpperCase();
      const res = store.approvePendingSong(code, activeParticipantId, queueItemId);
      if ("error" in res) {
        ack({ ok: false, error: res.error });
        return;
      }

      ack({ ok: true });
      io.to(code).emit("queue:updated", {
        queue: store.getClientQueue(res.state),
        pendingQueue: store.getClientPendingQueue(res.state),
      });
      const actor = res.state.participants.get(activeParticipantId)?.nickname ?? "Staff";
      emitActivity(code, `✅ ${actor} approved "${res.item.title}"`);
      if (res.startedPlaying) {
        io.to(code).emit("playback:updated", {
          playback: store.getClientPlayback(res.state),
          serverNowMs: Date.now(),
        });
        io.to(code).emit("skip:updated", { skipState: store.getSkipState(res.state) });
      }
    });

    socket.on("queue:reject", ({ roomCode, queueItemId }, ack) => {
      if (!activeParticipantId) {
        ack({ ok: false, error: "Join the room first" });
        return;
      }
      const code = roomCode.toUpperCase();
      const res = store.rejectPendingSong(code, activeParticipantId, queueItemId);
      if ("error" in res) {
        ack({ ok: false, error: res.error });
        return;
      }

      ack({ ok: true });
      io.to(code).emit("queue:updated", {
        queue: store.getClientQueue(res.state),
        pendingQueue: store.getClientPendingQueue(res.state),
        history: store.getClientHistory(res.state),
      });
      const actor = res.state.participants.get(activeParticipantId)?.nickname ?? "Staff";
      emitActivity(code, `❌ ${actor} declined "${res.rejectedItem.title}"`);
    });

    socket.on("room:set_staff_pin", ({ roomCode, staffPin }, ack) => {
      if (!activeParticipantId) {
        ack({ ok: false, error: "Join the room first" });
        return;
      }
      const code = roomCode.toUpperCase();
      const res = store.setStaffPin(code, activeParticipantId, staffPin);
      if ("error" in res) {
        ack({ ok: false, error: res.error });
        return;
      }

      ack({ ok: true, data: { hasStaffPin: res.hasStaffPin } });
      io.to(code).emit("room:settings_updated", {
        playbackMode: res.state.room.playbackMode,
        votingMode: res.state.room.votingMode,
        settings: res.state.room.settings,
        hasStaffPin: res.hasStaffPin,
      });
      const actor = res.state.participants.get(activeParticipantId)?.nickname ?? "Host";
      emitActivity(
        code,
        res.hasStaffPin
          ? `🔒 ${actor} enabled Venue Staff PIN lock`
          : `🔓 ${actor} removed Venue Staff PIN lock`
      );
    });

    socket.on("room:staff_auth", ({ roomCode, staffPin, desiredRole }, ack) => {
      if (!activeParticipantId) {
        ack({ ok: false, error: "Join the room first" });
        return;
      }
      const code = roomCode.toUpperCase();
      const res = store.authenticateStaff(code, activeParticipantId, staffPin, desiredRole);
      if ("error" in res) {
        ack({ ok: false, error: res.error });
        return;
      }

      const finalRole = res.participant.role === "ADMIN" ? "ADMIN" : "CO_HOST";
      ack({ ok: true, data: { role: finalRole } });
      io.to(code).emit("room:participants", {
        participants: [...res.state.participants.values()],
      });
      if (finalRole === "ADMIN") {
        io.to(code).emit("room:host_status", {
          hostConnected: true,
          transferredToNickname: res.participant.nickname,
        });
        emitActivity(code, `🛡️ ${res.participant.nickname} verified Staff PIN and claimed Host`);
      } else {
        emitActivity(code, `🛡️ ${res.participant.nickname} verified Staff PIN as Co-Host`);
      }
    });

    socket.on("room:attach_account", async (payload, ack) => {
      if (typeof ack !== "function") return;
      const participantId = activeParticipantId;
      const code = activeRoomCode;
      if (!participantId || !code) {
        ack({ ok: false, error: "Join the room first" });
        return;
      }
      const res = store.attachAccount(
        code,
        participantId,
        await findAccountId(payload?.accountToken)
      );
      if ("error" in res) {
        ack({ ok: false, error: res.error });
        return;
      }
      ack({ ok: true, data: res.ownership });
      io.to(code).emit("room:participants", {
        participants: [...res.state.participants.values()],
      });
    });

    socket.on("room:claim_ownership", (_payload, ack) => {
      if (typeof ack !== "function") return;
      if (!activeParticipantId || !activeRoomCode) {
        ack({ ok: false, error: "Join the room first" });
        return;
      }
      const res = store.claimOwnership(activeRoomCode, activeParticipantId);
      if ("error" in res) {
        ack({ ok: false, error: res.error });
        return;
      }
      ack({ ok: true, data: res.ownership });
      io.to(activeRoomCode).emit("room:participants", {
        participants: [...res.state.participants.values()],
      });
    });

    socket.on("room:take_host", (_payload, ack) => {
      if (typeof ack !== "function") return;
      if (!activeParticipantId || !activeRoomCode) {
        ack({ ok: false, error: "Join the room first" });
        return;
      }
      const res = store.takeHost(activeRoomCode, activeParticipantId);
      if ("error" in res) {
        ack({ ok: false, error: res.error });
        return;
      }
      ack({ ok: true });
      io.to(activeRoomCode).emit("room:participants", {
        participants: [...res.state.participants.values()],
      });
      io.to(activeRoomCode).emit("room:host_status", {
        hostConnected: true,
        transferredToNickname: res.participant.nickname,
      });
      emitActivity(activeRoomCode, `👑 ${res.participant.nickname} (owner) took over as Host`);
    });

    socket.on("room:analytics", (payload, ack) => {
      if (typeof ack !== "function") return;
      if (!activeParticipantId || !activeRoomCode) {
        ack({ ok: false, error: "Join the room first" });
        return;
      }
      const requestedDays = Math.round(Number(payload?.rangeDays));
      const res = store.getAnalytics(
        activeRoomCode,
        activeParticipantId,
        Number.isFinite(requestedDays) ? Math.min(365, Math.max(1, requestedDays)) : 30,
        typeof payload?.timeZone === "string" ? payload.timeZone : "UTC"
      );
      if ("error" in res) ack({ ok: false, error: res.error });
      else ack({ ok: true, data: res.analytics });
    });

    socket.on("chat:send", ({ roomCode, text }, ack) => {
      if (!activeParticipantId) {
        ack({ ok: false, error: "Join the room first" });
        return;
      }
      const code = roomCode.toUpperCase();
      const res = store.addChatMessage(code, activeParticipantId, text);
      if ("error" in res) {
        ack({ ok: false, error: res.error });
        return;
      }

      ack({ ok: true });
      io.to(code).emit("chat:message", { message: res.message });
    });

    socket.on("playback:control", ({ roomCode, action, offsetSec, queueItemId }, ack) => {
      if (!activeParticipantId) {
        ack({ ok: false, error: "Join the room first" });
        return;
      }
      const code = roomCode.toUpperCase();
      const prevTitle = store.getRoom(code)?.playback.nowPlaying?.title;
      const res = store.controlPlayback(
        code,
        activeParticipantId,
        action,
        offsetSec,
        queueItemId
      );
      if ("error" in res) {
        ack({ ok: false, error: res.error });
        return;
      }

      ack({ ok: true });
      if (res.stale) return;
      io.to(code).emit("playback:updated", {
        playback: store.getClientPlayback(res.state),
        serverNowMs: Date.now(),
      });
      io.to(code).emit("queue:updated", {
        queue: store.getClientQueue(res.state),
        history: store.getClientHistory(res.state),
      });
      io.to(code).emit("skip:updated", { skipState: store.getSkipState(res.state) });
      if (action === "skip" && prevTitle) {
        const actor = res.state.participants.get(activeParticipantId)?.nickname ?? "Host";
        emitActivity(code, `⏭️ ${actor} skipped "${prevTitle}"`);
      }
      if (action === "ended") {
        io.to(code).emit("room:participants", {
          participants: [...res.state.participants.values()],
        });
      }
      if (res.mysteryReveal) {
        io.to(code).emit("room:mystery_reveal", res.mysteryReveal);
        emitActivity(
          code,
          `🎭 Mystery DJ Reveal: "${res.mysteryReveal.trackTitle}" was picked by ${res.mysteryReveal.addedByNickname} (+${res.mysteryReveal.bonusKarma} Karma)`
        );
      }
      if (res.needsAutoDj) {
        triggerAutoDj(code);
      }
    });

    socket.on("playback:skip_vote", ({ roomCode, choice }, ack) => {
      if (!activeParticipantId) {
        ack({ ok: false, error: "Join the room first" });
        return;
      }
      const code = roomCode.toUpperCase();
      const prevTitle = store.getRoom(code)?.playback.nowPlaying?.title;
      const res = store.castSkipVote(code, activeParticipantId, choice);
      if ("error" in res) {
        ack({ ok: false, error: res.error });
        return;
      }

      ack({ ok: true });
      io.to(code).emit("skip:updated", { skipState: store.getSkipState(res.state) });
      if (res.skipped) {
        io.to(code).emit("playback:updated", {
          playback: store.getClientPlayback(res.state),
          serverNowMs: Date.now(),
        });
        io.to(code).emit("queue:updated", {
          queue: store.getClientQueue(res.state),
          history: store.getClientHistory(res.state),
        });
        if (prevTitle) {
          emitActivity(code, `⏭️ Crowd voted to skip "${prevTitle}"`);
        }
        if (res.needsAutoDj) {
          triggerAutoDj(code);
        }
      }
    });

    socket.on("room:update_settings", ({ roomCode, playbackMode, votingMode, settings }, ack) => {
      if (!activeParticipantId) {
        ack({ ok: false, error: "Join the room first" });
        return;
      }
      const code = roomCode.toUpperCase();
      const res = store.updateSettings(code, activeParticipantId, {
        playbackMode,
        votingMode,
        settings,
      });
      if ("error" in res) {
        ack({ ok: false, error: res.error });
        return;
      }

      ack({ ok: true });
      io.to(code).emit("room:settings_updated", {
        playbackMode: res.state.room.playbackMode,
        votingMode: res.state.room.votingMode,
        settings: res.state.room.settings,
      });
      if (settings?.fairRotation !== undefined) {
        io.to(code).emit("queue:updated", { queue: store.getClientQueue(res.state) });
      }
      // Re-broadcast queue & playback only when mysteryMode changed
      if (settings?.mysteryMode !== undefined) {
        io.to(code).emit("queue:updated", { queue: store.getClientQueue(res.state) });
        io.to(code).emit("playback:updated", {
          playback: store.getClientPlayback(res.state),
          serverNowMs: Date.now(),
        });
      }
      if (settings?.skipThresholdRatio !== undefined) {
        io.to(code).emit("skip:updated", { skipState: store.getSkipState(res.state) });
      }
      if (res.state.room.settings.autoDjEnabled && res.state.queue.length === 0) {
        triggerAutoDj(code);
      }
    });

    socket.on("participant:set_role", ({ roomCode, targetParticipantId, action }, ack) => {
      if (!activeParticipantId) {
        ack({ ok: false, error: "Join the room first" });
        return;
      }
      const code = roomCode.toUpperCase();
      const res = store.setParticipantRole(code, activeParticipantId, targetParticipantId, action);
      if ("error" in res) {
        ack({ ok: false, error: res.error });
        return;
      }

      ack({ ok: true });
      io.to(code).emit("room:participants", {
        participants: [...res.state.participants.values()],
      });
      const actorName = res.state.participants.get(activeParticipantId)?.nickname ?? "Host";
      const targetName = res.state.participants.get(targetParticipantId)?.nickname ?? "Guest";
      if (action === "promote_cohost") {
        emitActivity(code, `🛡️ ${actorName} promoted ${targetName} to Co-Host`);
      } else if (action === "demote_guest") {
        emitActivity(code, `🛡️ ${actorName} removed ${targetName} as Co-Host`);
      } else if (action === "transfer_host") {
        io.to(code).emit("room:host_status", {
          hostConnected: true,
          transferredToNickname: targetName,
        });
        emitActivity(code, `👑 ${actorName} transferred Host role to ${targetName}`);
      }
    });

    socket.on("participant:kick", ({ roomCode, targetParticipantId }, ack) => {
      if (!activeParticipantId) {
        ack({ ok: false, error: "Join the room first" });
        return;
      }
      const code = roomCode.toUpperCase();
      const res = store.kickParticipant(code, activeParticipantId, targetParticipantId);
      if ("error" in res) {
        ack({ ok: false, error: res.error });
        return;
      }

      const targetSockets = participantSockets.get(targetParticipantId);
      if (targetSockets) {
        for (const sid of targetSockets) {
          const targetSocket = io.sockets.sockets.get(sid);
          if (targetSocket) {
            targetSocket.emit("room:kicked", {
              reason: "You have been removed from this room by the host.",
            });
            targetSocket.leave(code);
            targetSocket.disconnect(true);
          }
        }
        participantSockets.delete(targetParticipantId);
      }

      ack({ ok: true });
      io.to(code).emit("room:participants", {
        participants: [...res.state.participants.values()],
      });
      io.to(code).emit("skip:updated", { skipState: store.getSkipState(res.state) });
      const actorName = res.state.participants.get(activeParticipantId)?.nickname ?? "Host";
      emitActivity(code, `🚫 ${actorName} kicked ${res.kickedParticipant.nickname}`);
    });

    socket.on("room:end", ({ roomCode }, ack) => {
      if (!activeParticipantId) {
        ack({ ok: false, error: "Join the room first" });
        return;
      }
      const code = roomCode.toUpperCase();
      const res = store.endRoom(code, activeParticipantId);
      if ("error" in res) {
        ack({ ok: false, error: res.error });
        return;
      }

      ack({ ok: true, data: { wrapped: res.wrapped } });
      io.to(code).emit("room:ended", { wrapped: res.wrapped });
    });

    socket.on("reaction:send", ({ roomCode, emoji }) => {
      if (!activeParticipantId) return;
      const code = roomCode.toUpperCase();
      const state = store.getRoom(code);
      const participant = state?.participants.get(activeParticipantId);
      if (!participant) return;

      io.to(code).emit("reaction:received", {
        id: crypto.randomUUID(),
        emoji: emoji.slice(0, 8),
        nickname: participant.nickname,
      });
    });

    socket.on("disconnect", () => {
      if (activeRoomCode && activeParticipantId) {
        // Only mark participant disconnected when their LAST active socket closes
        const remainingSockets = removeParticipantSocket(activeParticipantId, socket.id);
        if (remainingSockets > 0) {
          return;
        }
        const code = activeRoomCode;
        const result = store.setDisconnected(code, activeParticipantId);
        if (result) {
          const leftUser = result.state.participants.get(activeParticipantId);
          if (leftUser && leftUser.nickname !== "TV Display") {
            emitActivity(code, `🚪 ${leftUser.nickname} left the room`);
          }
          io.to(code).emit("room:participants", {
            participants: [...result.state.participants.values()],
          });
          if (result.transferredTo) {
            io.to(code).emit("room:host_status", {
              hostConnected: true,
              transferredToNickname: result.transferredTo.nickname,
            });
            emitActivity(
              code,
              `👑 ${result.transferredTo.nickname} is now the Host (original host can reclaim within 15m)`
            );
          } else if (result.isHost) {
            io.to(code).emit("room:host_status", {
              hostConnected: false,
            });
          }
          if (result.playbackPaused) {
            io.to(code).emit("playback:updated", {
              playback: result.state.playback,
              serverNowMs: Date.now(),
            });
          }
        }
      }
    });
  });

  // Refill +1 Vibe Token every 3 minutes for active Token-mode rooms
  const refillInterval = setInterval(() => {
    const updates = store.refillTokensForActiveRooms();
    for (const { code, participants } of updates) {
      io.to(code).emit("room:participants", { participants });
    }
  }, 3 * 60 * 1000);
  refillInterval.unref();

  // Auto-end completely empty 0-song rooms that have had 0 connected users for > 24 hours
  const cleanupInterval = setInterval(() => {
    const ended = store.cleanupAbandonedRooms();
    if (ended.length > 0) {
      app.log.info(`Auto-ended ${ended.length} abandoned room(s): ${ended.join(", ")}`);
    }
  }, 5 * 60 * 1000);
  cleanupInterval.unref();

  // Advance playback server-side for unattended rooms with keepPlayingWhenEmpty enabled
  const unattendedPlaybackInterval = setInterval(() => {
    const updates = store.advanceUnattendedRooms();
    for (const u of updates) {
      io.to(u.code).emit("playback:updated", {
        playback: store.getClientPlayback(u.state),
        serverNowMs: Date.now(),
      });
      io.to(u.code).emit("queue:updated", {
        queue: store.getClientQueue(u.state),
        history: store.getClientHistory(u.state),
      });
      io.to(u.code).emit("skip:updated", { skipState: store.getSkipState(u.state) });
      io.to(u.code).emit("room:participants", {
        participants: [...u.state.participants.values()],
      });
      if (u.mysteryReveal) {
        io.to(u.code).emit("room:mystery_reveal", u.mysteryReveal);
      }
      if (u.needsAutoDj) {
        triggerAutoDj(u.code);
      }
    }
  }, 5000);
  unattendedPlaybackInterval.unref();

  const close = async () => {
    clearInterval(refillInterval);
    clearInterval(cleanupInterval);
    clearInterval(unattendedPlaybackInterval);
    io.close();
    await app.close();
  };

  return { app, io, store, db, close };
}
