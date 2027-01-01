import { describe, expect, it, vi, beforeEach } from "vitest";
import { RoomStore } from "./roomStore.js";
import { parseIso8601Duration } from "../services/youtube.js";
import { cleanTrackQuery, parseLrc } from "../services/lyrics.js";
import { normalizeTrackTitle } from "../services/autodj.js";

// Mock external YouTube & SponsorBlock HTTP calls for deterministic unit tests
vi.mock("../services/youtube.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../services/youtube.js")>();
  return {
    ...actual,
    fetchYouTubeVideoDetails: vi.fn(async (videoId: string) => ({
      videoId,
      title: `Track ${videoId}`,
      channelName: "Test Channel",
      thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      durationSec: videoId === "LONGVIDEO11" ? 9999 : 200,
      embeddable: videoId !== "NOEMBED1234",
      isLive: videoId === "LIVESTREAM1",
    })),
  };
});

vi.mock("../services/sponsorblock.js", () => ({
  fetchSkipSegments: vi.fn(async () => [{ start: 0, end: 15, category: "intro" }]),
}));

describe("parseIso8601Duration", () => {
  it("parses YouTube ISO durations accurately", () => {
    expect(parseIso8601Duration("PT4M13S")).toBe(253);
    expect(parseIso8601Duration("PT1H2M3S")).toBe(3723);
    expect(parseIso8601Duration("PT45S")).toBe(45);
    expect(parseIso8601Duration(undefined)).toBe(0);
    expect(parseIso8601Duration("INVALID")).toBe(0);
  });
});

describe("RoomStore core logic", () => {
  let store: RoomStore;

  beforeEach(() => {
    store = new RoomStore();
  });

  it("creates rooms, reconnects host by token, and rejects non-existent rooms", () => {
    const { room, host, hostToken } = store.createRoom("Friday Mix", "DJ Host");
    expect(room.code).toMatch(/^VIBE-[A-Z0-9]{4}$/);
    expect(host.role).toBe("ADMIN");

    const joined = store.joinRoom(room.code, "DJ Host", hostToken);
    expect("error" in joined).toBe(false);
    if (!("error" in joined)) {
      expect(joined.participant.id).toBe(host.id);
      expect(joined.participant.role).toBe("ADMIN");
      expect(joined.participant.isConnected).toBe(true);
    }

    const missing = store.joinRoom("VIBE-0000", "Nobody");
    expect("error" in missing).toBe(true);
  });

  it("enforces embeddable, livestream, duplicate, max duration, queue lock, and per-user limits", async () => {
    const { room, host, hostToken } = store.createRoom("Rules Test", "Host");
    store.joinRoom(room.code, "Host", hostToken);
    const guestJoin = store.joinRoom(room.code, "Alice");
    if ("error" in guestJoin) throw new Error(guestJoin.error);
    const guest = guestJoin.participant;

    // Default limits are disabled (0)
    expect(room.settings.maxSongDurationSec).toBe(0);
    expect(room.settings.maxSongsPerUser).toBe(0);

    // Non-embeddable rejected
    expect("error" in (await store.addSong(room.code, guest.id, "NOEMBED1234"))).toBe(true);
    // Livestream rejected
    expect("error" in (await store.addSong(room.code, guest.id, "LIVESTREAM1"))).toBe(true);
    // Enable max duration limit (600s) -> long video rejected for guest
    store.updateSettings(room.code, host.id, { settings: { maxSongDurationSec: 600 } });
    expect("error" in (await store.addSong(room.code, guest.id, "LONGVIDEO11"))).toBe(true);

    // First valid track starts playing immediately
    const first = await store.addSong(room.code, guest.id, "AAAAAAAAAAA");
    expect("error" in first).toBe(false);
    if (!("error" in first)) {
      expect(first.startedPlaying).toBe(true);
      expect(first.item.skipSegments).toEqual([{ start: 0, end: 15, category: "intro" }]);
    }

    // Duplicate of Now Playing rejected
    expect("error" in (await store.addSong(room.code, guest.id, "AAAAAAAAAAA"))).toBe(true);

    // Lock queue: guest blocked, host allowed
    store.updateSettings(room.code, host.id, { settings: { queueLocked: true } });
    expect("error" in (await store.addSong(room.code, guest.id, "BBBBBBBBBBB"))).toBe(true);
    expect("error" in (await store.addSong(room.code, host.id, "BBBBBBBBBBB"))).toBe(false);

    // Unlock and test per-user limit (set to 1)
    store.updateSettings(room.code, host.id, {
      settings: { queueLocked: false, maxSongsPerUser: 1 },
    });
    expect("error" in (await store.addSong(room.code, guest.id, "CCCCCCCCCCC"))).toBe(false);
    expect("error" in (await store.addSong(room.code, guest.id, "DDDDDDDDDDD"))).toBe(true);
  });

  it("handles Classic voting, DJ karma, and auto-advance to highest-voted #2", async () => {
    const { room, host, hostToken } = store.createRoom("Vote Test", "Host");
    store.joinRoom(room.code, "Host", hostToken);
    const g1 = store.joinRoom(room.code, "Alice");
    const g2 = store.joinRoom(room.code, "Bob");
    if ("error" in g1 || "error" in g2) throw new Error("Join failed");

    await store.addSong(room.code, host.id, "TRACK000001"); // Now Playing
    const t2 = await store.addSong(room.code, g1.participant.id, "TRACK000002");
    const t3 = await store.addSong(room.code, g2.participant.id, "TRACK000003");
    if ("error" in t2 || "error" in t3) throw new Error("Add failed");

    // Host upvotes t3 -> moves t3 into #2 ahead of t2 and awards Bob +2 karma
    const v1 = store.voteSong(room.code, host.id, t3.item.id, 1);
    expect("error" in v1).toBe(false);
    if (!("error" in v1)) {
      expect(v1.state.queue[0].id).toBe(t3.item.id);
      expect(v1.state.participants.get(g2.participant.id)?.karmaScore).toBe(2);
    }

    // Non-admin cannot control playback
    expect("error" in store.controlPlayback(room.code, g1.participant.id, "skip")).toBe(true);

    // Current track finishes -> promotes t3 to Now Playing and gives Host +5 completion karma
    const ended = store.controlPlayback(room.code, host.id, "ended");
    expect("error" in ended).toBe(false);
    if (!("error" in ended)) {
      expect(ended.state.playback.nowPlaying?.id).toBe(t3.item.id);
      expect(ended.state.participants.get(host.id)?.karmaScore).toBe(5);
    }
  });

  it("handles Vibe Token economy, rejects NaN/over-spend, and refills capped at 10", async () => {
    const { room, host, hostToken } = store.createRoom("Token Test", "Host");
    store.joinRoom(room.code, "Host", hostToken);
    const g1 = store.joinRoom(room.code, "Alice");
    if ("error" in g1) throw new Error("Join failed");

    store.updateSettings(room.code, host.id, { votingMode: "TOKENS" });
    await store.addSong(room.code, host.id, "TRACK000001");
    const t2 = await store.addSong(room.code, host.id, "TRACK000002");
    if ("error" in t2) throw new Error("Add failed");

    // NaN, 0, negative, and overspend are all rejected cleanly
    expect("error" in store.voteSong(room.code, g1.participant.id, t2.item.id, Number.NaN)).toBe(true);
    expect("error" in store.voteSong(room.code, g1.participant.id, t2.item.id, 0)).toBe(true);
    expect("error" in store.voteSong(room.code, g1.participant.id, t2.item.id, -1)).toBe(true);
    expect("error" in store.voteSong(room.code, g1.participant.id, t2.item.id, 6)).toBe(true);

    // Super-Boost +3 works and leaves 2 tokens
    const boost = store.voteSong(room.code, g1.participant.id, t2.item.id, 3);
    expect("error" in boost).toBe(false);
    if (!("error" in boost)) {
      expect(boost.state.participants.get(g1.participant.id)?.tokensRemaining).toBe(2);
      expect(boost.state.queue[0].netVotes).toBe(3);
    }

    // Refill adds +1 up to cap of 10
    for (let i = 0; i < 12; i++) {
      store.refillTokensForActiveRooms();
    }
    const state = store.getRoom(room.code)!;
    expect(state.participants.get(g1.participant.id)?.tokensRemaining).toBe(10);
  });

  it("handles Tug-of-War Skip votes, toggle-off, and Party Wrapped on room end", async () => {
    const { room, host, hostToken } = store.createRoom("Party", "Host");
    store.joinRoom(room.code, "Host", hostToken);
    const g1 = store.joinRoom(room.code, "Alice");
    const g2 = store.joinRoom(room.code, "Bob");
    if ("error" in g1 || "error" in g2) throw new Error("Join failed");

    // 3 connected users -> skipThresholdRatio 0.4 -> ceil(1.2) = 2 net skips required
    await store.addSong(room.code, host.id, "TRACK000001");
    await store.addSong(room.code, g1.participant.id, "TRACK000002");

    // Alice votes skip (1/2)
    const s1 = store.castSkipVote(room.code, g1.participant.id, "skip");
    expect("error" in s1).toBe(false);
    if (!("error" in s1)) expect(s1.skipped).toBe(false);

    // Bob votes keep -> net skips = 0
    store.castSkipVote(room.code, g2.participant.id, "keep");
    // Host votes skip -> 2 skip vs 1 keep = 1 net skip (still < 2)
    const s2 = store.castSkipVote(room.code, host.id, "skip");
    if (!("error" in s2)) expect(s2.skipped).toBe(false);

    // Bob toggles off his keep vote -> 2 skip vs 0 keep = 2 net skips -> auto-skips!
    const s3 = store.castSkipVote(room.code, g2.participant.id, "keep");
    expect("error" in s3).toBe(false);
    if (!("error" in s3)) {
      expect(s3.skipped).toBe(true);
      expect(s3.state.playback.nowPlaying?.youtubeVideoId).toBe("TRACK000002");
    }

    // End room -> generates Party Wrapped and blocks future joins
    const ended = store.endRoom(room.code, host.id);
    expect("error" in ended).toBe(false);
    if (!("error" in ended)) {
      expect(ended.wrapped.totalSongsPlayed).toBe(2);
      expect(ended.wrapped.playedTracks).toHaveLength(2);
    }
    expect("error" in store.joinRoom(room.code, "Latecomer")).toBe(true);
  });

  it("supports private room passcodes, mood presets, dedications, co-host/transfer, mystery mode, and Auto-DJ", async () => {
    const { room, host, hostToken } = store.createRoom("Private Party", "Host", {
      passcode: "1234",
      moodPresetId: "90s-rock",
    });
    expect(room.hasPasscode).toBe(true);

    // Mood preset pre-seeded Now Playing + Up Next tracks and synced Auto-DJ preferences
    const initialState = store.getRoom(room.code)!;
    expect(initialState.playback.nowPlaying).not.toBeNull();
    expect(initialState.queue.length).toBeGreaterThanOrEqual(2);
    expect(initialState.room.settings.autoDjEnabled).toBe(true);
    expect(initialState.room.settings.autoDjLanguage).toBe("English");
    expect(initialState.room.settings.autoDjGenre).toBe("Rock");
    expect(initialState.room.settings.autoDjArtists).toContain("Nirvana");

    // Host joins with token (no passcode needed)
    expect("error" in store.joinRoom(room.code, "Host", hostToken)).toBe(false);

    // Guest without passcode or with wrong passcode is rejected
    const noPin = store.joinRoom(room.code, "Alice");
    expect("error" in noPin && noPin.error).toBe("PASSCODE_REQUIRED");
    const badPin = store.joinRoom(room.code, "Alice", undefined, "9999");
    expect("error" in badPin && badPin.error).toBe("Invalid room passcode");

    // Guest with correct passcode joins
    const aliceJoin = store.joinRoom(room.code, "Alice", undefined, "1234");
    expect("error" in aliceJoin).toBe(false);
    if ("error" in aliceJoin) throw new Error(aliceJoin.error);
    const alice = aliceJoin.participant;

    // Pass the Mic: promote Alice to Co-Host so she can skip/control playback
    expect("error" in store.setParticipantRole(room.code, host.id, alice.id, "promote_cohost")).toBe(false);
    expect(store.getRoom(room.code)!.participants.get(alice.id)?.role).toBe("CO_HOST");
    expect("error" in store.controlPlayback(room.code, alice.id, "pause")).toBe(false);

    // Transfer Host to Alice -> Alice becomes ADMIN, old Host becomes CO_HOST
    expect("error" in store.setParticipantRole(room.code, host.id, alice.id, "transfer_host")).toBe(false);
    expect(store.getRoom(room.code)!.participants.get(alice.id)?.role).toBe("ADMIN");
    expect(store.getRoom(room.code)!.participants.get(host.id)?.role).toBe("CO_HOST");

    // Dedication + Mystery Mode ("Aux Roulette")
    store.updateSettings(room.code, alice.id, { settings: { mysteryMode: true } });
    const dedAdd = await store.addSong(room.code, host.id, "DEDICATED01", {
      dedication: "For Sarah's birthday!",
    });
    expect("error" in dedAdd).toBe(false);
    if (!("error" in dedAdd)) {
      expect(dedAdd.item.dedication).toBe("For Sarah's birthday!");
      // Client view masks submitter in Mystery Mode
      const clientQueue = store.getClientQueue(dedAdd.state);
      const masked = clientQueue.find((q) => q.id === dedAdd.item.id);
      expect(masked?.addedByNickname).toBe("Mystery DJ");
    }

    // Auto-DJ Filler queues 2 diverse tracks with reason attribution when queue empties
    const autoState = store.getRoom(room.code)!;
    autoState.queue = [];
    store.updateSettings(room.code, alice.id, { settings: { autoDjEnabled: true } });
    const filled = await store.fillWithAutoDj(room.code);
    expect(filled).not.toBeNull();
    expect(filled!.added.length).toBe(2);
    expect(filled!.added.every((t) => t.isAutoDj)).toBe(true);
    expect(filled!.added.every((t) => Boolean(t.dedication))).toBe(true);
    expect(filled!.added[0].channelName).not.toBe(filled!.added[1].channelName);
    expect(normalizeTrackTitle("Linkin Park - Numb (Official Video)")).toBe(
      normalizeTrackTitle("Linkin Park - Numb [Lyrics]")
    );
    expect(normalizeTrackTitle("साजन रे (Official Video)")).toBe("साजन रे");
  });

  it("cleans track titles and parses synced LRC lyrics", () => {
    expect(cleanTrackQuery("Queen - Bohemian Rhapsody (Official Video Remastered)")).toBe(
      "Queen - Bohemian Rhapsody"
    );
    const lines = parseLrc("[00:12.50] Is this the real life?\n[00:16.00] Is this just fantasy?");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toEqual({ timeSec: 12.5, text: "Is this the real life?" });
    expect(lines[1]).toEqual({ timeSec: 16, text: "Is this just fantasy?" });
  });

  it("immediately transfers Host on disconnect (Co-Host first, then Guest) and lets original Host reclaim within 15 minutes", () => {
    const { room, host, hostToken } = store.createRoom("Auto Transfer", "OriginalHost");
    store.joinRoom(room.code, "OriginalHost", hostToken);
    const g1 = store.joinRoom(room.code, "GuestOne");
    const g2 = store.joinRoom(room.code, "GuestTwo");
    if ("error" in g1 || "error" in g2) throw new Error("Join failed");

    // Promote GuestTwo to CO_HOST
    store.setParticipantRole(room.code, host.id, g2.participant.id, "promote_cohost");

    // OriginalHost disconnects -> GuestTwo (CO_HOST) is IMMEDIATELY promoted to Host
    const d1 = store.setDisconnected(room.code, host.id);
    expect(d1?.transferredTo?.id).toBe(g2.participant.id);
    expect(store.getRoom(room.code)!.room.hostParticipantId).toBe(g2.participant.id);
    expect(store.getRoom(room.code)!.participants.get(host.id)?.role).toBe("CO_HOST");

    // OriginalHost reconnects within 15 minutes -> automatically reclaims Host!
    const reclaimed = store.joinRoom(room.code, "OriginalHost", hostToken);
    expect("error" in reclaimed).toBe(false);
    if (!("error" in reclaimed)) {
      expect(reclaimed.reclaimedHost).toBe(true);
      expect(reclaimed.participant.role).toBe("ADMIN");
      expect(store.getRoom(room.code)!.room.hostParticipantId).toBe(host.id);
      expect(store.getRoom(room.code)!.participants.get(g2.participant.id)?.role).toBe("CO_HOST");
    }

    // If OriginalHost disconnects again and >15 minutes pass, new Host keeps Host
    store.setDisconnected(room.code, host.id);
    const state = store.getRoom(room.code)!;
    state.originalHostReclaimUntilMs = Date.now() - 1000; // simulate >15m elapsed
    const lateReturn = store.joinRoom(room.code, "OriginalHost", hostToken);
    expect("error" in lateReturn).toBe(false);
    if (!("error" in lateReturn)) {
      expect(lateReturn.reclaimedHost).toBe(false);
      expect(lateReturn.participant.role).toBe("CO_HOST");
      expect(store.getRoom(room.code)!.room.hostParticipantId).toBe(g2.participant.id);
    }
  });

  it("auto-claims Host on abandoned rooms, keeps idle rooms with songs reusable, and cleans up 0-song empty rooms", async () => {
    const { room, host, hostToken } = store.createRoom("Ghost Room", "OldHost");
    store.joinRoom(room.code, "OldHost", hostToken);

    // Host disconnects -> room has 0 connected users
    store.setDisconnected(room.code, host.id);

    // New user joins abandoned room -> automatically promoted to Host (ADMIN)
    const newcomer = store.joinRoom(room.code, "NewDJ");
    expect("error" in newcomer).toBe(false);
    if (!("error" in newcomer)) {
      expect(newcomer.autoClaimedHost).toBe(true);
      expect(newcomer.participant.role).toBe("ADMIN");
      expect(newcomer.state.room.hostParticipantId).toBe(newcomer.participant.id);
      expect(newcomer.state.participants.get(host.id)?.role).toBe("CO_HOST");

      // NewDJ disconnects with 0 songs ever added -> cleanupAbandonedRooms(0) marks room as ENDED
      store.setDisconnected(room.code, newcomer.participant.id);
      const ended = store.cleanupAbandonedRooms(0);
      expect(ended).toContain(room.code);
      expect(store.getRoom(room.code)?.room.status).toBe("ENDED");
      expect(store.listActiveRooms().some((r) => r.code === room.code)).toBe(false);
    }

    // Room with songs stays ACTIVE (reusable the next day!) even when 0 users are online
    const dailyRoom = store.createRoom("Daily Office Mix", "OfficeHost");
    store.joinRoom(dailyRoom.room.code, "OfficeHost", dailyRoom.hostToken);
    await store.addSong(dailyRoom.room.code, dailyRoom.host.id, "DAILY000001");
    store.setDisconnected(dailyRoom.room.code, dailyRoom.host.id);
    expect(store.cleanupAbandonedRooms(0)).not.toContain(dailyRoom.room.code);
    expect(store.getRoom(dailyRoom.room.code)?.room.status).toBe("ACTIVE");

    // Room with keepActive: true stays visible in public Active Rooms even with 0 connected users & 0 songs
    const pinned = store.createRoom("Office Radio", "OfficeHost");
    expect(pinned.room.settings.keepActive).toBe(false);
    store.joinRoom(pinned.room.code, "OfficeHost", pinned.hostToken);
    store.updateSettings(pinned.room.code, pinned.host.id, { settings: { keepActive: true } });
    store.setDisconnected(pinned.room.code, pinned.host.id);
    expect(store.cleanupAbandonedRooms(0)).not.toContain(pinned.room.code);
    expect(store.getRoom(pinned.room.code)?.room.status).toBe("ACTIVE");
    expect(store.listActiveRooms().some((r) => r.code === pinned.room.code)).toBe(true);
  });

  it("supports pinning a song to #2 above higher-voted tracks and kicking/blocking guests", async () => {
    const { room, host, hostToken } = store.createRoom("Moderation Test", "Host");
    store.joinRoom(room.code, "Host", hostToken);
    const trollJoin = store.joinRoom(room.code, "Troll");
    if ("error" in trollJoin) throw new Error(trollJoin.error);
    const troll = trollJoin.participant;

    await store.addSong(room.code, host.id, "SONG0000001"); // Now Playing
    const s2 = await store.addSong(room.code, host.id, "SONG0000002");
    const s3 = await store.addSong(room.code, host.id, "SONG0000003");
    if ("error" in s2 || "error" in s3) throw new Error("Add failed");

    // Upvote s2 so it leads by votes
    store.voteSong(room.code, troll.id, s2.item.id, 1);
    expect(store.getRoom(room.code)!.queue[0].id).toBe(s2.item.id);

    // Host pins s3 -> s3 jumps to #2 ahead of s2 despite fewer votes
    expect("error" in store.pinSong(room.code, host.id, s3.item.id)).toBe(false);
    expect(store.getRoom(room.code)!.queue[0].id).toBe(s3.item.id);
    expect(store.getRoom(room.code)!.queue[0].isPinned).toBe(true);

    // Non-moderator cannot pin
    expect("error" in store.pinSong(room.code, troll.id, s2.item.id)).toBe(true);

    // Host kicks Troll -> Troll is disconnected and blocked from rejoining with their token
    const kicked = store.kickParticipant(room.code, host.id, troll.id);
    expect("error" in kicked).toBe(false);
    const rejoin = store.joinRoom(room.code, "Troll", trollJoin.guestToken);
    expect("error" in rejoin).toBe(true);
  });

  it("supports room chat messages, Host drag-and-drop queue reordering, and smoothFadeEnabled setting", async () => {
    const { room, host, hostToken } = store.createRoom("DJ Lounge", "Host");
    expect(room.settings.smoothFadeEnabled).toBe(false);
    store.joinRoom(room.code, "Host", hostToken);
    const guestJoin = store.joinRoom(room.code, "Alice");
    if ("error" in guestJoin) throw new Error(guestJoin.error);
    const alice = guestJoin.participant;

    await store.addSong(room.code, host.id, "SONG0000001"); // Now Playing
    const s2 = await store.addSong(room.code, host.id, "SONG0000002");
    const s3 = await store.addSong(room.code, host.id, "SONG0000003");
    if ("error" in s2 || "error" in s3) throw new Error("Add failed");

    // Non-moderator cannot reorder queue
    expect("error" in store.reorderQueue(room.code, alice.id, [s3.item.id, s2.item.id])).toBe(true);
    // Host reorders [s3, s2]
    const reordered = store.reorderQueue(room.code, host.id, [s3.item.id, s2.item.id]);
    expect("error" in reordered).toBe(false);
    if (!("error" in reordered)) {
      expect(reordered.state.queue.map((q) => q.id)).toEqual([s3.item.id, s2.item.id]);
    }

    // Chat messages attach current trackTitle and reject empty strings
    expect("error" in store.addChatMessage(room.code, alice.id, "   ")).toBe(true);
    const chat = store.addChatMessage(room.code, alice.id, "This track is fire!");
    expect("error" in chat).toBe(false);
    if (!("error" in chat)) {
      expect(chat.message.text).toBe("This track is fire!");
      expect(chat.message.nickname).toBe("Alice");
      expect(chat.message.trackTitle).toContain("SONG0000001");
    }

    // Smooth fade setting toggles cleanly
    store.updateSettings(room.code, host.id, { settings: { smoothFadeEnabled: true } });
    expect(store.getRoom(room.code)?.room.settings.smoothFadeEnabled).toBe(true);

    // Keep Playing When Empty prevents pause on host disconnect and advances unattended tracks
    expect(room.settings.keepPlayingWhenEmpty).toBe(false);
    store.updateSettings(room.code, host.id, { settings: { keepPlayingWhenEmpty: true } });
    const disc = store.setDisconnected(room.code, host.id);
    expect(disc?.playbackPaused).toBe(false);
    expect(store.getRoom(room.code)?.playback.isPlaying).toBe(true);

    // Simulate track duration elapsed -> advanceUnattendedRooms promotes next track automatically
    const futureMs = Date.now() + 250 * 1000;
    const advanced = store.advanceUnattendedRooms(futureMs);
    expect(advanced.some((a) => a.code === room.code)).toBe(true);
    expect(store.getRoom(room.code)?.playback.nowPlaying?.id).toBe(s3.item.id);
  });

  it("enforces single Host invariant, blocks transfer to offline/TV Display, and clears reclaim on manual transfer", () => {
    const { room, host, hostToken } = store.createRoom("Host Invariants", "OriginalHost");
    store.joinRoom(room.code, "OriginalHost", hostToken);

    const tvJoin = store.joinRoom(room.code, "TV Display");
    const bobJoin = store.joinRoom(room.code, "Bob");
    if ("error" in tvJoin || "error" in bobJoin) throw new Error("Join failed");

    // Cannot manually transfer Host to TV Display
    expect("error" in store.setParticipantRole(room.code, host.id, tvJoin.participant.id, "transfer_host")).toBe(true);

    // Cannot manually transfer Host to an offline participant
    store.setDisconnected(room.code, bobJoin.participant.id);
    expect("error" in store.setParticipantRole(room.code, host.id, bobJoin.participant.id, "transfer_host")).toBe(true);

    // When Host leaves and ONLY TV Display is connected, TV Display is NOT promoted
    const hostDiscOnlyTv = store.setDisconnected(room.code, host.id);
    expect(hostDiscOnlyTv?.transferredTo).toBeUndefined();
    expect(store.getRoom(room.code)?.room.hostParticipantId).toBe(host.id);

    // Bob rejoins -> auto-claims Host because real Host is offline
    const bobRejoin = store.joinRoom(room.code, "Bob", bobJoin.guestToken);
    expect("error" in bobRejoin).toBe(false);
    if (!("error" in bobRejoin)) {
      expect(bobRejoin.autoClaimedHost).toBe(true);
      expect(bobRejoin.participant.role).toBe("ADMIN");
    }

    // OriginalHost rejoins within 15m -> reclaims Host
    const origRejoin = store.joinRoom(room.code, "OriginalHost", hostToken);
    expect("error" in origRejoin).toBe(false);
    if (!("error" in origRejoin)) {
      expect(origRejoin.reclaimedHost).toBe(true);
      expect(origRejoin.participant.role).toBe("ADMIN");
    }

    // Manual transfer from OriginalHost -> Bob succeeds, enforces single ADMIN, and clears reclaim window
    const manual = store.setParticipantRole(room.code, host.id, bobJoin.participant.id, "transfer_host");
    expect("error" in manual).toBe(false);
    const admins = [...store.getRoom(room.code)!.participants.values()].filter((p) => p.role === "ADMIN");
    expect(admins).toHaveLength(1);
    expect(admins[0].id).toBe(bobJoin.participant.id);

    // OriginalHost disconnects & rejoins -> does NOT reclaim Host because manual transfer was intentional
    store.setDisconnected(room.code, host.id);
    const afterManualRejoin = store.joinRoom(room.code, "OriginalHost", hostToken);
    expect("error" in afterManualRejoin).toBe(false);
    if (!("error" in afterManualRejoin)) {
      expect(afterManualRejoin.reclaimedHost).toBeFalsy();
      expect(afterManualRejoin.participant.role).toBe("CO_HOST");
      expect(store.getRoom(room.code)?.room.hostParticipantId).toBe(bobJoin.participant.id);
    }
  });

  it("supports Personal Playlist rooms with custom codes, unlisted privacy, and endless loop (excluding removed tracks)", async () => {
    const { room, host, hostToken } = store.createRoom("Late Night Chill", "Robo", {
      customCode: "robo-chill",
      isPersonal: true,
    });
    expect(room.code).toBe("ROBO-CHILL");
    expect(room.settings.unlisted).toBe(true);
    expect(room.settings.loopPlaylist).toBe(true);
    expect(room.settings.autoDjEnabled).toBe(false);

    // Duplicate custom code is rejected
    expect(() =>
      store.createRoom("Another Room", "Someone", { customCode: "ROBO-CHILL" })
    ).toThrow(/already taken/i);

    store.joinRoom(room.code, "Robo", hostToken);
    // Unlisted personal room is hidden from public Active Rooms list
    expect(store.listActiveRooms().some((r) => r.code === "ROBO-CHILL")).toBe(false);

    // Add 3 tracks: SONG1 plays, SONG2 & SONG3 queued; remove SONG2 so only SONG1 & SONG3 should loop
    await store.addSong(room.code, host.id, "SONG0000001");
    const s2 = await store.addSong(room.code, host.id, "SONG0000002");
    await store.addSong(room.code, host.id, "SONG0000003");
    if ("error" in s2) throw new Error(s2.error);
    store.removeSong(room.code, host.id, s2.item.id);

    // Finish SONG1 -> SONG3 plays
    store.advanceToNext(room.code, "PLAYED");
    expect(store.getRoom(room.code)?.playback.nowPlaying?.youtubeVideoId).toBe("SONG0000003");

    // Finish SONG3 (queue now empty) -> loopPlaylist re-queues SONG1 & SONG3 (NOT removed SONG2)
    const looped = store.advanceToNext(room.code, "PLAYED");
    expect("error" in looped).toBe(false);
    if (!("error" in looped)) {
      expect(looped.needsAutoDj).toBe(false);
      expect(looped.state.playback.nowPlaying?.youtubeVideoId).toBe("SONG0000001");
      expect(looped.state.queue.map((q) => q.youtubeVideoId)).toEqual(["SONG0000003"]);
    }
  });

  it("enforces Venue Mode Staff PIN lock, staff authentication with rate limiting, and Staff Approval Queue", async () => {
    const { room, host, hostToken } = store.createRoom("Himalayan Java", "Owner");
    store.joinRoom(room.code, "Owner", hostToken);
    const guestJoin = store.joinRoom(room.code, "Customer");
    const staffJoin = store.joinRoom(room.code, "Barista");
    if ("error" in guestJoin || "error" in staffJoin) throw new Error("Join failed");
    const customer = guestJoin.participant;
    const barista = staffJoin.participant;

    // Non-host cannot set Staff PIN
    expect("error" in store.setStaffPin(room.code, customer.id, "2026")).toBe(true);
    // Too-short PIN rejected
    expect("error" in store.setStaffPin(room.code, host.id, "12")).toBe(true);
    // Host sets Staff PIN -> Venue Lock active
    const pinRes = store.setStaffPin(room.code, host.id, "cafe2026");
    expect("error" in pinRes).toBe(false);
    expect(store.getRoom(room.code)?.room.hasStaffPin).toBe(true);

    // Owner disconnects -> random Customer must NOT inherit Host when Staff PIN is set
    const disc = store.setDisconnected(room.code, host.id);
    expect(disc?.transferredTo).toBeUndefined();
    expect(store.getRoom(room.code)?.room.hostParticipantId).toBe(host.id);

    // New customer joining while Owner is offline must NOT auto-claim Host
    const lateGuest = store.joinRoom(room.code, "LateCustomer");
    expect("error" in lateGuest).toBe(false);
    if (!("error" in lateGuest)) {
      expect(lateGuest.autoClaimedHost).toBeFalsy();
      expect(lateGuest.participant.role).toBe("GUEST");
    }

    // Wrong PIN fails and triggers rate-limit after 5 attempts
    for (let i = 0; i < 5; i++) {
      const bad = store.authenticateStaff(room.code, customer.id, "wrongpin", "ADMIN");
      expect("error" in bad).toBe(true);
    }
    const lockedOut = store.authenticateStaff(room.code, customer.id, "cafe2026", "ADMIN");
    expect("error" in lockedOut).toBe(true);
    if ("error" in lockedOut) {
      expect(lockedOut.error).toMatch(/too many/i);
    }

    // Barista authenticates with correct Staff PIN -> becomes Host (ADMIN)
    const authRes = store.authenticateStaff(room.code, barista.id, "cafe2026", "ADMIN");
    expect("error" in authRes).toBe(false);
    expect(store.getRoom(room.code)?.room.hostParticipantId).toBe(barista.id);
    expect(store.getRoom(room.code)?.participants.get(barista.id)?.role).toBe("ADMIN");

    // Enable Staff Approval Queue
    store.updateSettings(room.code, barista.id, {
      settings: { approvalRequired: true, venueName: "Himalayan Java" },
    });

    // Barista (Host) adds a song -> bypasses approval and starts playing immediately
    const hostSong = await store.addSong(room.code, barista.id, "HOST0000001");
    expect("error" in hostSong).toBe(false);
    if (!("error" in hostSong)) {
      expect(hostSong.pendingApproval).toBeFalsy();
      expect(hostSong.startedPlaying).toBe(true);
    }

    // Customer adds 2 songs -> both enter pendingQueue (NOT live queue)
    const req1 = await store.addSong(room.code, customer.id, "PEND0000001");
    const req2 = await store.addSong(room.code, customer.id, "PEND0000002");
    expect("error" in req1 || "error" in req2).toBe(false);
    if ("error" in req1 || "error" in req2) throw new Error("Add failed");
    expect(req1.pendingApproval).toBe(true);
    expect(req2.pendingApproval).toBe(true);
    expect(store.getRoom(room.code)?.queue).toHaveLength(0);
    expect(store.getRoom(room.code)?.pendingQueue).toHaveLength(2);

    // Non-moderator cannot approve
    expect("error" in store.approvePendingSong(room.code, customer.id, req1.item.id)).toBe(true);

    // Barista approves req1 -> moves into live queue; rejects req2 -> moves into history as REMOVED
    const approved = store.approvePendingSong(room.code, barista.id, req1.item.id);
    expect("error" in approved).toBe(false);
    expect(store.getRoom(room.code)?.queue.map((q) => q.id)).toEqual([req1.item.id]);

    const rejected = store.rejectPendingSong(room.code, barista.id, req2.item.id);
    expect("error" in rejected).toBe(false);
    expect(store.getRoom(room.code)?.pendingQueue).toHaveLength(0);
    expect(
      store.getRoom(room.code)?.history.some((h) => h.id === req2.item.id && h.status === "REMOVED")
    ).toBe(true);

    // Removing Staff PIN clears hasStaffPin
    const clearPin = store.setStaffPin(room.code, barista.id, null);
    expect("error" in clearPin).toBe(false);
    expect(store.getRoom(room.code)?.room.hasStaffPin).toBe(false);

    // Venue Branding Studio settings sanitization: themes, custom hex, promo slides, logo data URL, menu/review URLs
    const brandingRes = store.updateSettings(room.code, barista.id, {
      settings: {
        venueTheme: "warm_cafe",
        venueCustomHex: "#d97706",
        venueLogoUrl: "data:image/webp;base64,AAAA",
        venueMenuUrl: "https://himalayanjava.com/menu",
        venueReviewUrl: "javascript:alert(1)", // should be stripped to ""
        venueSocialHandle: "@himalayanjava",
        venueInterstitialEnabled: true,
        venuePromoSlides: [
          { id: "s1", title: "Iced Caramel Latte", badge: "Rs. 280", subtitle: "2-for-1 till 7PM" },
          { id: "s2", title: "   " }, // empty title should be filtered out
        ],
      },
    });
    expect("error" in brandingRes).toBe(false);
    const updatedSettings = store.getRoom(room.code)?.room.settings;
    expect(updatedSettings?.venueTheme).toBe("warm_cafe");
    expect(updatedSettings?.venueCustomHex).toBe("#d97706");
    expect(updatedSettings?.venueMenuUrl).toBe("https://himalayanjava.com/menu");
    expect(updatedSettings?.venueReviewUrl).toBe("");
    expect(updatedSettings?.venuePromoSlides).toHaveLength(1);
    expect(updatedSettings?.venueInterstitialEnabled).toBe(true);

    // Unsafe logo protocol rejected
    const badLogo = store.updateSettings(room.code, barista.id, {
      settings: { venueLogoUrl: "javascript:evil()" },
    });
    expect("error" in badLogo).toBe(true);

    // Auto-DJ Preferences (Language, Genre, Artists, Buffer) persist & trim cleanly
    const autoDjPrefRes = store.updateSettings(room.code, barista.id, {
      settings: {
        autoDjEnabled: true,
        autoDjLanguage: "  Nepali  ",
        autoDjGenre: " Acoustic ",
        autoDjArtists: " Sabin Rai, Sajjan Raj Vaidya ",
        autoDjMinQueue: 3,
      },
    });
    expect("error" in autoDjPrefRes).toBe(false);
    const djSettings = store.getRoom(room.code)?.room.settings;
    expect(djSettings?.autoDjLanguage).toBe("Nepali");
    expect(djSettings?.autoDjGenre).toBe("Acoustic");
    expect(djSettings?.autoDjArtists).toBe("Sabin Rai, Sajjan Raj Vaidya");
    expect(djSettings?.autoDjMinQueue).toBe(3);

    // Force-triggering Auto-DJ works even when queue already has songs
    const forcedAutoDj = await store.fillWithAutoDj(room.code, { force: true });
    expect(forcedAutoDj?.added.length).toBeGreaterThan(0);
  });
});

describe("Playback position never runs past the end of the track", () => {
  const TRACK_SEC = 200;
  let store: RoomStore;

  beforeEach(() => {
    store = new RoomStore();
  });

  async function setup() {
    const { room, host, hostToken } = store.createRoom("Overrun", "Host");
    store.joinRoom(room.code, "Host", hostToken);
    await store.addSong(room.code, host.id, "AAAAAAAAAAA");
    await store.addSong(room.code, host.id, "BBBBBBBBBBB");
    const state = store.getRoom(room.code)!;
    const runClock = (sec: number) => {
      state.playback.startedAtServerMs = Date.now() - sec * 1000;
    };
    return { code: room.code, host, hostToken, state, runClock };
  }

  it("clamps the saved position when the host drops, then moves on (still paused) on return", async () => {
    const { code, host, hostToken, state, runClock } = await setup();
    runClock(500);
    store.setDisconnected(code, host.id);
    expect(state.playback.offsetSec).toBe(TRACK_SEC);

    const back = store.joinRoom(code, "Host", hostToken);
    expect("error" in back ? null : back.advancedOnReturn).toBeTruthy();
    expect(state.playback.nowPlaying?.youtubeVideoId).toBe("BBBBBBBBBBB");
    expect(state.playback.offsetSec).toBe(0);
    expect(state.playback.isPlaying).toBe(false);
  });

  it("keeps the position when the host returns mid-track", async () => {
    const { code, host, hostToken, state, runClock } = await setup();
    runClock(60);
    store.setDisconnected(code, host.id);
    const back = store.joinRoom(code, "Host", hostToken);
    expect("error" in back ? null : back.advancedOnReturn).toBeUndefined();
    expect(state.playback.nowPlaying?.youtubeVideoId).toBe("AAAAAAAAAAA");
    expect(state.playback.offsetSec).toBeCloseTo(60, 0);
  });

  it("does not cut off a track when a second host tab or a guest joins", async () => {
    const { code, hostToken, state, runClock } = await setup();
    runClock(500);
    store.joinRoom(code, "Host", hostToken);
    store.joinRoom(code, "Guest");
    expect(state.playback.nowPlaying?.youtubeVideoId).toBe("AAAAAAAAAAA");
  });

  it("clamps pause and seek, and moves on when resuming a finished track", async () => {
    const { code, host, state, runClock } = await setup();
    store.controlPlayback(code, host.id, "seek", 9999);
    expect(state.playback.offsetSec).toBe(TRACK_SEC);
    store.controlPlayback(code, host.id, "seek", 0);
    runClock(500);
    store.controlPlayback(code, host.id, "pause");
    expect(state.playback.offsetSec).toBe(TRACK_SEC);
    store.controlPlayback(code, host.id, "play");
    expect(state.playback.nowPlaying?.youtubeVideoId).toBe("BBBBBBBBBBB");
    expect(state.playback.offsetSec).toBe(0);
  });

  it("ignores player messages about a track that is no longer playing", async () => {
    const { code, host, state } = await setup();
    const firstId = state.playback.nowPlaying!.id;
    store.controlPlayback(code, host.id, "ended", undefined, firstId);
    const late = store.controlPlayback(code, host.id, "ended", undefined, firstId);
    expect("error" in late ? null : late.stale).toBe(true);
    expect(state.playback.nowPlaying?.youtubeVideoId).toBe("BBBBBBBBBBB");
  });
});

describe("Fair rotation and room ownership", () => {
  let store: RoomStore;

  beforeEach(() => {
    store = new RoomStore();
  });

  const join = (code: string, name: string, token?: string, accountId?: string) => {
    const res = store.joinRoom(code, name, token, undefined, accountId);
    if ("error" in res) throw new Error(res.error);
    return res;
  };
  const vid = (n: number) => `video${String(n).padStart(6, "0")}`;

  it("alternates guests while songs play, and re-sorts when switched on", async () => {
    const { room, host, hostToken } = store.createRoom("Rotation", "Host");
    join(room.code, "Host", hostToken);
    const ana = join(room.code, "Ana").participant;
    const ben = join(room.code, "Ben").participant;
    for (let i = 1; i <= 4; i++) await store.addSong(room.code, ana.id, vid(i));
    for (let i = 5; i <= 6; i++) await store.addSong(room.code, ben.id, vid(i));
    const state = store.getRoom(room.code)!;
    store.updateSettings(room.code, host.id, { settings: { fairRotation: true } });

    const order: string[] = [];
    while (state.playback.nowPlaying) {
      order.push(state.playback.nowPlaying.addedByNickname);
      store.advanceToNext(room.code, "PLAYED");
    }
    expect(order).toEqual(["Ana", "Ben", "Ana", "Ben", "Ana", "Ana"]);
  });

  it("never makes a guest Host of an owned room, and the owner gets it back anywhere", () => {
    const { room, host, hostToken } = store.createRoom("Owned", "Owner", {
      ownerAccountId: "acct-1",
    });
    join(room.code, "Owner", hostToken, "acct-1");
    const guest = join(room.code, "Guest").participant;
    store.setDisconnected(room.code, host.id);
    expect(guest.role).toBe("GUEST");
    expect(join(room.code, "Stranger", undefined, "acct-2").participant.role).toBe("GUEST");

    const newDevice = join(room.code, "Owner", undefined, "acct-1").participant;
    expect(newDevice.role).toBe("ADMIN");
  });

  it("joins the owner as Co-Host while someone hosts, until they choose to take over", () => {
    const { room, hostToken } = store.createRoom("Venue", "Staff", { ownerAccountId: "acct-1" });
    const staff = join(room.code, "Staff", hostToken).participant;
    const owner = join(room.code, "Owner", undefined, "acct-1").participant;
    expect([staff.role, owner.role]).toEqual(["ADMIN", "CO_HOST"]);

    expect("error" in store.endRoom(room.code, staff.id)).toBe(true);
    expect("error" in store.kickParticipant(room.code, staff.id, owner.id)).toBe(true);
    expect("error" in store.getAnalytics(room.code, staff.id, 30, "UTC")).toBe(true);
    expect("error" in store.takeHost(room.code, staff.id)).toBe(true);
    store.takeHost(room.code, owner.id);
    expect([staff.role, owner.role]).toEqual(["CO_HOST", "ADMIN"]);
  });

  it("only lets the room's creator link it to an account", async () => {
    const { room, host, hostToken } = store.createRoom("Legacy", "Creator");
    await new Promise((r) => setTimeout(r, 5));
    const guest = join(room.code, "Guest", undefined, "acct-2").participant;
    expect(guest.role).toBe("ADMIN"); // unowned room: the first to arrive becomes Host
    expect("error" in store.claimOwnership(room.code, guest.id)).toBe(true);

    join(room.code, "Creator", hostToken);
    expect("error" in store.claimOwnership(room.code, host.id)).toBe(true); // not signed in
    store.attachAccount(room.code, host.id, "acct-1");
    const claimed = store.claimOwnership(room.code, host.id);
    expect("error" in claimed ? null : claimed.ownership).toEqual({
      isOwner: true,
      canClaimOwnership: false,
    });
  });
});
