import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { io as ioc, type Socket } from "socket.io-client";
import type {
  ClientToServerEvents,
  QueueItem,
  ServerToClientEvents,
  WrappedSummary,
} from "@vibequeue/shared";
import { createVibeQueueServer } from "./server.js";

vi.mock("./services/youtube.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./services/youtube.js")>();
  return {
    ...actual,
    fetchYouTubeVideoDetails: vi.fn(async (videoId: string) => ({
      videoId,
      title: `Song ${videoId}`,
      channelName: "Integration Artist",
      thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      durationSec: 180,
      embeddable: true,
      isLive: false,
    })),
  };
});

vi.mock("./services/sponsorblock.js", () => ({
  fetchSkipSegments: vi.fn(async () => []),
}));

type ClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

function connectClient(baseUrl: string): Promise<ClientSocket> {
  return new Promise((resolve, reject) => {
    const socket: ClientSocket = ioc(baseUrl, {
      transports: ["websocket"],
      forceNew: true,
    });
    socket.once("connect", () => resolve(socket));
    socket.once("connect_error", reject);
  });
}

function waitForEvent<K extends keyof ServerToClientEvents>(
  socket: ClientSocket,
  event: K,
  predicate?: (payload: Parameters<ServerToClientEvents[K]>[0]) => boolean
): Promise<Parameters<ServerToClientEvents[K]>[0]> {
  return new Promise((resolve) => {
    const rawSocket = socket as unknown as {
      on: (ev: string, fn: (payload: Parameters<ServerToClientEvents[K]>[0]) => void) => void;
      off: (ev: string, fn: (payload: Parameters<ServerToClientEvents[K]>[0]) => void) => void;
    };
    const handler = (payload: Parameters<ServerToClientEvents[K]>[0]) => {
      if (!predicate || predicate(payload)) {
        rawSocket.off(event, handler);
        resolve(payload);
      }
    };
    rawSocket.on(event, handler);
  });
}

describe("VibeQueue REST + Socket.IO integration", () => {
  let baseUrl: string;
  let closeServer: () => Promise<void>;

  beforeAll(async () => {
    const server = await createVibeQueueServer({ logger: false, useDatabase: false });
    await server.app.listen({ port: 0, host: "127.0.0.1" });
    const addr = server.app.server.address();
    if (!addr || typeof addr === "string") throw new Error("Failed to bind ephemeral port");
    baseUrl = `http://127.0.0.1:${addr.port}`;
    closeServer = server.close;
  });

  afterAll(async () => {
    await closeServer();
  });

  it("runs a full multi-client party lifecycle over HTTP and Socket.IO", async () => {
    // 1. Health check
    const healthRes = await fetch(`${baseUrl}/health`);
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as { status: string };
    expect(health.status).toBe("ok");

    // 2. Create room via REST
    const createRes = await fetch(`${baseUrl}/api/rooms`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ roomName: "Integration Party", hostNickname: "HostDJ" }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      room: { code: string };
      hostToken: string;
    };
    const roomCode = created.room.code;

    // 3. Connect Host + 2 Guests over WebSockets
    const [hostSocket, guest1Socket, guest2Socket] = await Promise.all([
      connectClient(baseUrl),
      connectClient(baseUrl),
      connectClient(baseUrl),
    ]);

    try {
      const hostJoin = await new Promise<{ ok: boolean }>((resolve) => {
        hostSocket.emit(
          "room:join",
          { roomCode, nickname: "HostDJ", guestToken: created.hostToken },
          resolve
        );
      });
      expect(hostJoin.ok).toBe(true);

      const g1Join = await new Promise<{ ok: boolean }>((resolve) => {
        guest1Socket.emit("room:join", { roomCode, nickname: "Alice" }, resolve);
      });
      const g2Join = await new Promise<{ ok: boolean }>((resolve) => {
        guest2Socket.emit("room:join", { roomCode, nickname: "Bob" }, resolve);
      });
      expect(g1Join.ok).toBe(true);
      expect(g2Join.ok).toBe(true);

      // 4. Add 3 songs (first starts playing, next 2 enter Up Next queue)
      const add1 = await new Promise<{ ok: boolean; data?: { item: QueueItem } }>((resolve) => {
        hostSocket.emit("queue:add", { roomCode, urlOrId: "SONG0000001" }, resolve);
      });
      const add2 = await new Promise<{ ok: boolean; data?: { item: QueueItem } }>((resolve) => {
        guest1Socket.emit("queue:add", { roomCode, urlOrId: "SONG0000002" }, resolve);
      });
      const add3Updated = waitForEvent(
        hostSocket,
        "queue:updated",
        (p) => p.queue.length === 2
      );
      const add3 = await new Promise<{ ok: boolean; data?: { item: QueueItem } }>((resolve) => {
        guest2Socket.emit("queue:add", { roomCode, urlOrId: "SONG0000003" }, resolve);
      });
      expect(add1.ok && add2.ok && add3.ok).toBe(true);
      await add3Updated;
      const song3Id = add3.data!.item.id;

      // 5. Alice & Bob upvote SONG0000003 -> should move to #2 (queue[0]) on Host's screen
      const queueUpdatedPromise = waitForEvent(hostSocket, "queue:updated");
      await new Promise((resolve) => {
        guest1Socket.emit("queue:vote", { roomCode, queueItemId: song3Id, delta: 1 }, resolve);
      });
      const queueUpdate = await queueUpdatedPromise;
      expect(queueUpdate.queue[0].youtubeVideoId).toBe("SONG0000003");
      expect(queueUpdate.queue[0].netVotes).toBe(1);

      // 6. Live emoji reaction broadcast
      const reactionPromise = waitForEvent(guest2Socket, "reaction:received");
      guest1Socket.emit("reaction:send", { roomCode, emoji: "🔥" });
      const reaction = await reactionPromise;
      expect(reaction.emoji).toBe("🔥");
      expect(reaction.nickname).toBe("Alice");

      // 7. Host updates settings to Synced + Tokens mode -> guests receive broadcast
      const settingsPromise = waitForEvent(guest1Socket, "room:settings_updated");
      await new Promise((resolve) => {
        hostSocket.emit(
          "room:update_settings",
          { roomCode, playbackMode: "SYNCED", votingMode: "TOKENS" },
          resolve
        );
      });
      const settingsUpdate = await settingsPromise;
      expect(settingsUpdate.playbackMode).toBe("SYNCED");
      expect(settingsUpdate.votingMode).toBe("TOKENS");

      // 8. Tug-of-war skip (3 users -> 2 net skips triggers auto-skip to SONG0000003)
      const playbackPromise = waitForEvent(guest2Socket, "playback:updated");
      await new Promise((resolve) => {
        guest1Socket.emit("playback:skip_vote", { roomCode, choice: "skip" }, resolve);
      });
      await new Promise((resolve) => {
        guest2Socket.emit("playback:skip_vote", { roomCode, choice: "skip" }, resolve);
      });
      const nextPlayback = await playbackPromise;
      expect(nextPlayback.playback.nowPlaying?.youtubeVideoId).toBe("SONG0000003");

      // 9. Host ends party -> all clients receive Party Wrapped
      const wrappedPromise = waitForEvent(guest1Socket, "room:ended");
      await new Promise((resolve) => {
        hostSocket.emit("room:end", { roomCode }, resolve);
      });
      const endedPayload = (await wrappedPromise) as { wrapped: WrappedSummary };
      expect(endedPayload.wrapped.roomCode).toBe(roomCode);
      expect(endedPayload.wrapped.totalSongsPlayed).toBe(2);

      // 10. Permanent shareable recap endpoint returns the ended room's wrapped summary
      const wrappedRes = await fetch(`${baseUrl}/api/rooms/${roomCode}/wrapped`);
      expect(wrappedRes.status).toBe(200);
      const wrappedJson = (await wrappedRes.json()) as {
        status: string;
        wrapped: WrappedSummary;
      };
      expect(wrappedJson.status).toBe("ENDED");
      expect(wrappedJson.wrapped.totalSongsPlayed).toBe(2);
      expect(wrappedJson.wrapped.playedTracks.map((t) => t.youtubeVideoId)).toEqual([
        "SONG0000001",
        "SONG0000003",
      ]);
    } finally {
      hostSocket.disconnect();
      guest1Socket.disconnect();
      guest2Socket.disconnect();
    }
  });

  it("handles multi-tab host disconnect, immediate host transfer, 15m reclaim, and manual transfer over Socket.IO", async () => {
    const createRes = await fetch(`${baseUrl}/api/rooms`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ roomName: "Host Transfer Party", hostNickname: "HostDJ" }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      room: { code: string };
      hostToken: string;
    };
    const roomCode = created.room.code;

    const [hostTab1, hostTab2, aliceSocket] = await Promise.all([
      connectClient(baseUrl),
      connectClient(baseUrl),
      connectClient(baseUrl),
    ]);
    let hostRejoinSocket: ClientSocket | null = null;

    try {
      // Host opens 2 tabs with the same token, Alice joins as Guest
      const [h1, h2, aJoin] = await Promise.all([
        new Promise<{ ok: boolean }>((resolve) =>
          hostTab1.emit("room:join", { roomCode, nickname: "HostDJ", guestToken: created.hostToken }, resolve)
        ),
        new Promise<{ ok: boolean }>((resolve) =>
          hostTab2.emit("room:join", { roomCode, nickname: "HostDJ", guestToken: created.hostToken }, resolve)
        ),
        new Promise<{ ok: boolean; data?: { snapshot: { self: { id: string } } } }>((resolve) =>
          aliceSocket.emit("room:join", { roomCode, nickname: "Alice" }, resolve)
        ),
      ]);
      expect(h1.ok && h2.ok && aJoin.ok).toBe(true);
      const aliceId = aJoin.data!.snapshot.self.id;

      // Closing Host Tab 2 must NOT disconnect Host or transfer Host while Tab 1 is still open
      let unexpectedTransfer = false;
      const transferWatcher = () => {
        unexpectedTransfer = true;
      };
      aliceSocket.on("room:host_status", transferWatcher);
      hostTab2.disconnect();
      await new Promise((r) => setTimeout(r, 80));
      aliceSocket.off("room:host_status", transferWatcher);
      expect(unexpectedTransfer).toBe(false);

      // Closing Host Tab 1 (last socket) immediately transfers Host to Alice
      const autoTransferPromise = waitForEvent(
        aliceSocket,
        "room:host_status",
        (p) => p.hostConnected && p.transferredToNickname === "Alice"
      );
      const participantsAfterAuto = waitForEvent(
        aliceSocket,
        "room:participants",
        (p) => p.participants.some((u) => u.id === aliceId && u.role === "ADMIN")
      );
      hostTab1.disconnect();
      const [autoStatus, autoParticipants] = await Promise.all([
        autoTransferPromise,
        participantsAfterAuto,
      ]);
      expect(autoStatus.hostConnected).toBe(true);
      expect(autoParticipants.participants.filter((u) => u.role === "ADMIN")).toHaveLength(1);

      // Original Host reconnects within 15 minutes -> automatically reclaims Host
      hostRejoinSocket = await connectClient(baseUrl);
      const reclaimPromise = waitForEvent(
        aliceSocket,
        "room:host_status",
        (p) => p.hostConnected && p.transferredToNickname === "HostDJ"
      );
      const rejoinAck = await new Promise<{ ok: boolean }>((resolve) =>
        hostRejoinSocket!.emit(
          "room:join",
          { roomCode, nickname: "HostDJ", guestToken: created.hostToken },
          resolve
        )
      );
      expect(rejoinAck.ok).toBe(true);
      const reclaimStatus = await reclaimPromise;
      expect(reclaimStatus.transferredToNickname).toBe("HostDJ");

      // Original Host manually transfers Host to Alice -> broadcasts room:host_status & keeps single ADMIN
      const manualStatusPromise = waitForEvent(
        aliceSocket,
        "room:host_status",
        (p) => p.hostConnected && p.transferredToNickname === "Alice"
      );
      const manualParticipantsPromise = waitForEvent(
        aliceSocket,
        "room:participants",
        (p) => p.participants.some((u) => u.id === aliceId && u.role === "ADMIN")
      );
      const manualAck = await new Promise<{ ok: boolean }>((resolve) =>
        hostRejoinSocket!.emit(
          "participant:set_role",
          { roomCode, targetParticipantId: aliceId, action: "transfer_host" },
          resolve
        )
      );
      expect(manualAck.ok).toBe(true);
      const [manualStatus, manualParticipants] = await Promise.all([
        manualStatusPromise,
        manualParticipantsPromise,
      ]);
      expect(manualStatus.hostConnected).toBe(true);
      expect(manualParticipants.participants.filter((u) => u.role === "ADMIN")).toHaveLength(1);
    } finally {
      hostTab1.disconnect();
      hostTab2.disconnect();
      hostRejoinSocket?.disconnect();
      aliceSocket.disconnect();
    }
  });

  it("lets an owner sign in elsewhere, regain the room and see analytics", async () => {
    const post = (path: string, body: unknown, token?: string) =>
      fetch(`${baseUrl}${path}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(body),
      });
    const signup = await post("/api/auth/signup", {
      email: "Owner@Example.com",
      password: "correct horse",
    });
    expect(signup.status).toBe(201);
    const login = await post("/api/auth/login", {
      email: "owner@example.com",
      password: "correct horse",
    });
    const { token } = (await login.json()) as { token: string };
    const created = await post("/api/rooms", { roomName: "Cafe", passcode: "4321" }, token);
    const { room } = (await created.json()) as { room: { code: string; hasOwner: boolean } };
    expect(room.hasOwner).toBe(true);
    expect(JSON.stringify(room)).not.toContain("owner@example.com");

    // A new device: no room token and no passcode, only the account
    const owner = await connectClient(baseUrl);
    const joined = await owner.emitWithAck("room:join", {
      roomCode: room.code,
      nickname: "Owner",
      accountToken: token,
    });
    expect(joined.data?.snapshot.self.role).toBe("ADMIN");
    expect(joined.data?.snapshot.isOwner).toBe(true);

    const guest = await connectClient(baseUrl);
    await guest.emitWithAck("room:join", {
      roomCode: room.code,
      nickname: "Guest",
      passcode: "4321",
    });
    const query = { roomCode: room.code, rangeDays: 30, timeZone: "Asia/Kathmandu" };
    expect((await owner.emitWithAck("room:analytics", query)).data?.hourly).toHaveLength(24);
    expect((await guest.emitWithAck("room:analytics", query)).ok).toBe(false);
    expect((await guest.emitWithAck("room:take_host", { roomCode: room.code })).ok).toBe(false);

    const mine = await fetch(`${baseUrl}/api/me/rooms`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(((await mine.json()) as { rooms: unknown[] }).rooms).toHaveLength(1);
    expect((await fetch(`${baseUrl}/api/me/rooms`)).status).toBe(401);

    owner.disconnect();
    guest.disconnect();
  });
});
