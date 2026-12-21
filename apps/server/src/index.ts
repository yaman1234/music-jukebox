import "dotenv/config";
import crypto from "node:crypto";
import Fastify from "fastify";
import cors from "@fastify/cors";
import { Server as SocketIOServer } from "socket.io";
import type { ClientToServerEvents, ServerToClientEvents } from "@vibequeue/shared";
import { RoomStore } from "./store/roomStore.js";
import { searchYouTube } from "./services/youtube.js";

const PORT = Number(process.env.PORT ?? 4000);
const CORS_ORIGIN = process.env.CORS_ORIGIN ?? "http://localhost:3000";

const app = Fastify({ logger: true });
const store = new RoomStore();

await app.register(cors, {
  origin: CORS_ORIGIN.split(","),
  credentials: true,
});

// REST Endpoints
app.get("/health", async () => ({
  status: "ok",
  timestamp: new Date().toISOString(),
}));

app.post<{ Body: { roomName?: string; hostNickname?: string } }>("/api/rooms", async (req, reply) => {
  const { roomName = "Party Room", hostNickname = "Host" } = req.body ?? {};
  const { room, host, hostToken } = store.createRoom(roomName, hostNickname);
  return reply.code(201).send({ room, host, hostToken });
});

app.get<{ Params: { code: string } }>("/api/rooms/:code", async (req, reply) => {
  const state = store.getRoom(req.params.code);
  if (!state) return reply.code(404).send({ error: "Room not found" });
  return {
    room: state.room,
    participantCount: [...state.participants.values()].filter((p) => p.isConnected).length,
    queueLength: state.queue.length,
  };
});

app.get<{ Querystring: { q?: string } }>("/api/youtube/search", async (req, reply) => {
  const q = req.query.q?.trim() ?? "";
  if (!q) {
    return reply.send({ results: [], apiKeyConfigured: Boolean(process.env.YOUTUBE_API_KEY?.trim()), cached: false });
  }
  const result = await searchYouTube(q);
  return reply.send(result);
});

// Socket.IO Server attached to Fastify's HTTP server
const io = new SocketIOServer<ClientToServerEvents, ServerToClientEvents>(app.server, {
  cors: {
    origin: CORS_ORIGIN.split(","),
    credentials: true,
  },
});

io.on("connection", (socket) => {
  let activeRoomCode: string | null = null;
  let activeParticipantId: string | null = null;

  socket.on("room:join", ({ roomCode, nickname, guestToken }, ack) => {
    const code = roomCode.toUpperCase();
    const res = store.joinRoom(code, nickname, guestToken);
    if ("error" in res) {
      ack({ ok: false, error: res.error });
      return;
    }

    activeRoomCode = code;
    activeParticipantId = res.participant.id;
    socket.join(code);

    const snapshot = store.getSnapshot(res.state, res.participant);
    ack({ ok: true, data: { snapshot, guestToken: res.guestToken } });

    io.to(code).emit("room:participants", {
      participants: [...res.state.participants.values()],
    });
    if (res.participant.role === "ADMIN") {
      io.to(code).emit("room:host_status", { hostConnected: true });
    }
  });

  socket.on("queue:add", async ({ roomCode, urlOrId, title, channelName, durationSec }, ack) => {
    if (!activeParticipantId) {
      ack({ ok: false, error: "Join the room first" });
      return;
    }
    const code = roomCode.toUpperCase();
    const res = await store.addSong(code, activeParticipantId, urlOrId, { title, channelName, durationSec });
    if ("error" in res) {
      ack({ ok: false, error: res.error });
      return;
    }

    ack({ ok: true, data: { item: res.item } });
    io.to(code).emit("queue:updated", { queue: res.state.queue });

    if (res.startedPlaying) {
      io.to(code).emit("playback:updated", {
        playback: res.state.playback,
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
    io.to(code).emit("queue:updated", { queue: res.state.queue });
    if (res.startedPlaying) {
      io.to(code).emit("playback:updated", {
        playback: res.state.playback,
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
    io.to(code).emit("queue:updated", { queue: res.state.queue });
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
    io.to(code).emit("queue:updated", { queue: res.state.queue });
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
      playback: res.state.playback,
      serverNowMs: Date.now(),
    });
    io.to(code).emit("queue:updated", { queue: res.state.queue });
    io.to(code).emit("skip:updated", { skipState: store.getSkipState(res.state) });
    if (action === "ended") {
      io.to(code).emit("room:participants", {
        participants: [...res.state.participants.values()],
      });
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
        playback: res.state.playback,
        serverNowMs: Date.now(),
      });
      io.to(code).emit("queue:updated", { queue: res.state.queue });
    }
  });

  socket.on("room:update_settings", ({ roomCode, playbackMode, votingMode, settings }, ack) => {
    if (!activeParticipantId) {
      ack({ ok: false, error: "Join the room first" });
      return;
    }
    const code = roomCode.toUpperCase();
    const res = store.updateSettings(code, activeParticipantId, { playbackMode, votingMode, settings });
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
      const code = activeRoomCode;
      const result = store.setDisconnected(code, activeParticipantId, () => {
        io.to(code).emit("room:host_status", { hostConnected: false });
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
setInterval(() => {
  const updates = store.refillTokensForActiveRooms();
  for (const { code, participants } of updates) {
    io.to(code).emit("room:participants", { participants });
  }
}, 3 * 60 * 1000);

await app.listen({ port: PORT, host: "0.0.0.0" });
app.log.info(`VibeQueue server running on http://localhost:${PORT}`);
