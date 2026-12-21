import crypto from "node:crypto";
import Fastify, { type FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import { Server as SocketIOServer } from "socket.io";
import { MOOD_PRESETS, type ClientToServerEvents, type ServerToClientEvents } from "@vibequeue/shared";
import { RoomStore } from "./store/roomStore.js";
import { searchYouTube } from "./services/youtube.js";
import { fetchLyrics } from "./services/lyrics.js";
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
    Body: { roomName?: string; hostNickname?: string; passcode?: string; moodPresetId?: string };
  }>("/api/rooms", async (req, reply) => {
    const { roomName = "Party Room", hostNickname = "Host", passcode, moodPresetId } = req.body ?? {};
    const { room, host, hostToken } = store.createRoom(roomName, hostNickname, {
      passcode,
      moodPresetId,
    });
    return reply.code(201).send({ room, host, hostToken });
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

  const triggerAutoDj = (code: string) => {
    void store.fillWithAutoDj(code).then((filled) => {
      if (!filled) return;
      io.to(code).emit("queue:updated", { queue: store.getClientQueue(filled.state) });
      if (filled.startedPlaying) {
        io.to(code).emit("playback:updated", {
          playback: store.getClientPlayback(filled.state),
          serverNowMs: Date.now(),
        });
        io.to(code).emit("skip:updated", { skipState: store.getSkipState(filled.state) });
      }
    });
  };

  const participantSockets = new Map<string, string>();

  io.on("connection", (socket) => {
    let activeRoomCode: string | null = null;
    let activeParticipantId: string | null = null;

    socket.on("room:join", ({ roomCode, nickname, guestToken, passcode }, ack) => {
      const code = roomCode.toUpperCase();
      const res = store.joinRoom(code, nickname, guestToken, passcode);
      if ("error" in res) {
        ack({ ok: false, error: res.error });
        return;
      }

      activeRoomCode = code;
      activeParticipantId = res.participant.id;
      participantSockets.set(res.participant.id, socket.id);
      socket.join(code);

      const snapshot = store.getSnapshot(res.state, res.participant);
      ack({ ok: true, data: { snapshot, guestToken: res.guestToken } });

      io.to(code).emit("room:participants", {
        participants: [...res.state.participants.values()],
      });
      if (res.autoClaimedHost) {
        io.to(code).emit("room:host_status", {
          hostConnected: true,
          transferredToNickname: res.participant.nickname,
        });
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

      ack({ ok: true, data: { item: res.item } });
      io.to(code).emit("queue:updated", { queue: store.getClientQueue(res.state) });

      if (res.startedPlaying) {
        io.to(code).emit("playback:updated", {
          playback: store.getClientPlayback(res.state),
          serverNowMs: Date.now(),
        });
        io.to(code).emit("skip:updated", { skipState: store.getSkipState(res.state) });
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
      if (res.startedPlaying) {
        io.to(code).emit("playback:updated", {
          playback: store.getClientPlayback(res.state),
          serverNowMs: Date.now(),
        });
        io.to(code).emit("skip:updated", { skipState: store.getSkipState(res.state) });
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
    });

    socket.on("playback:control", ({ roomCode, action, offsetSec }, ack) => {
      if (!activeParticipantId) {
        ack({ ok: false, error: "Join the room first" });
        return;
      }
      const code = roomCode.toUpperCase();
      const res = store.controlPlayback(code, activeParticipantId, action, offsetSec);
      if ("error" in res) {
        ack({ ok: false, error: res.error });
        return;
      }

      ack({ ok: true });
      io.to(code).emit("playback:updated", {
        playback: store.getClientPlayback(res.state),
        serverNowMs: Date.now(),
      });
      io.to(code).emit("queue:updated", {
        queue: store.getClientQueue(res.state),
        history: store.getClientHistory(res.state),
      });
      io.to(code).emit("skip:updated", { skipState: store.getSkipState(res.state) });
      if (action === "ended") {
        io.to(code).emit("room:participants", {
          participants: [...res.state.participants.values()],
        });
      }
      if (res.mysteryReveal) {
        io.to(code).emit("room:mystery_reveal", res.mysteryReveal);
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

      const targetSocketId = participantSockets.get(targetParticipantId);
      if (targetSocketId) {
        const targetSocket = io.sockets.sockets.get(targetSocketId);
        if (targetSocket) {
          targetSocket.emit("room:kicked", {
            reason: "You have been removed from this room by the host.",
          });
          targetSocket.leave(code);
          targetSocket.disconnect(true);
        }
        participantSockets.delete(targetParticipantId);
      }

      ack({ ok: true });
      io.to(code).emit("room:participants", {
        participants: [...res.state.participants.values()],
      });
      io.to(code).emit("skip:updated", { skipState: store.getSkipState(res.state) });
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
        if (participantSockets.get(activeParticipantId) === socket.id) {
          participantSockets.delete(activeParticipantId);
        }
        const code = activeRoomCode;
        const result = store.setDisconnected(code, activeParticipantId, () => {
          const transferred = store.autoTransferHost(code);
          if (transferred) {
            io.to(code).emit("room:participants", {
              participants: [...transferred.state.participants.values()],
            });
            io.to(code).emit("room:host_status", {
              hostConnected: true,
              transferredToNickname: transferred.newHost.nickname,
            });
          } else {
            io.to(code).emit("room:host_status", { hostConnected: false });
          }
        });
        if (result) {
          io.to(code).emit("room:participants", {
            participants: [...result.state.participants.values()],
          });
          if (result.isHost) {
            io.to(code).emit("room:host_status", {
              hostConnected: false,
              graceEndsAtMs: result.graceEndsAtMs,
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

  // Auto-end rooms that have had 0 connected users for > 15 minutes
  const cleanupInterval = setInterval(() => {
    const ended = store.cleanupAbandonedRooms();
    if (ended.length > 0) {
      app.log.info(`Auto-ended ${ended.length} abandoned room(s): ${ended.join(", ")}`);
    }
  }, 5 * 60 * 1000);
  cleanupInterval.unref();

  const close = async () => {
    clearInterval(refillInterval);
    clearInterval(cleanupInterval);
    io.close();
    await app.close();
  };

  return { app, io, store, db, close };
}
