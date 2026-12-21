import crypto from "node:crypto";
import {
  extractYouTubePlaylistId,
  extractYouTubeVideoId,
  formatDuration,
  getYouTubeThumbnail,
  sortQueue,
  type Participant,
  type PlaybackMode,
  type PlaybackState,
  type QueueItem,
  type Room,
  type RoomSettings,
  type RoomSnapshot,
  type SkipVoteState,
  type VotingMode,
  type WrappedSummary,
} from "@vibequeue/shared";
import { fetchYouTubePlaylistVideos, fetchYouTubeVideoDetails } from "../services/youtube.js";
import { fetchSkipSegments } from "../services/sponsorblock.js";

const HOST_RECONNECT_GRACE_MS = 5 * 60 * 1000; // 5 minutes

interface InternalRoomState {
  room: Room;
  participants: Map<string, Participant>;
  guestTokenToParticipantId: Map<string, string>;
  queue: QueueItem[];
  history: QueueItem[];
  playback: PlaybackState;
  skipVotes: Map<string, "skip" | "keep">;
  hostGraceEndsAtMs?: number;
  hostDisconnectTimer?: NodeJS.Timeout;
}

const DEFAULT_SETTINGS: RoomSettings = {
  maxSongDurationSec: 600,
  maxSongsPerUser: 5,
  skipThresholdRatio: 0.4,
  queueLocked: false,
  sponsorBlockEnabled: true,
};

function generateRoomCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let suffix = "";
  for (let i = 0; i < 4; i++) {
    suffix += chars[crypto.randomInt(0, chars.length)];
  }
  return `VIBE-${suffix}`;
}

export class RoomStore {
  private rooms = new Map<string, InternalRoomState>();

  createRoom(roomName: string, hostNickname: string): { room: Room; host: Participant; hostToken: string } {
    let code = generateRoomCode();
    while (this.rooms.has(code)) {
      code = generateRoomCode();
    }

    const roomId = crypto.randomUUID();
    const hostId = crypto.randomUUID();
    const hostToken = crypto.randomBytes(16).toString("hex");
    const now = new Date().toISOString();

    const room: Room = {
      id: roomId,
      code,
      name: roomName.trim() || "Untitled Party",
      hostParticipantId: hostId,
      playbackMode: "HOST_ONLY",
      votingMode: "CLASSIC",
      settings: { ...DEFAULT_SETTINGS },
      status: "ACTIVE",
      createdAt: now,
    };

    const host: Participant = {
      id: hostId,
      roomId,
      nickname: hostNickname.trim() || "Host",
      role: "ADMIN",
      tokensRemaining: 5,
      karmaScore: 0,
      isConnected: false,
      joinedAt: now,
    };

    const state: InternalRoomState = {
      room,
      participants: new Map([[hostId, host]]),
      guestTokenToParticipantId: new Map([[hostToken, hostId]]),
      queue: [],
      history: [],
      playback: {
        nowPlaying: null,
        isPlaying: false,
        startedAtServerMs: Date.now(),
        offsetSec: 0,
      },
      skipVotes: new Map(),
    };

    this.rooms.set(code, state);
    return { room, host, hostToken };
  }

  getRoom(code: string): InternalRoomState | undefined {
    return this.rooms.get(code.toUpperCase());
  }

  joinRoom(
    code: string,
    nickname: string,
    existingToken?: string
  ): { state: InternalRoomState; participant: Participant; guestToken: string } | { error: string } {
    const state = this.getRoom(code);
    if (!state) return { error: "Room not found" };
    if (state.room.status === "ENDED") return { error: "This room has already ended" };

    if (existingToken) {
      const existingId = state.guestTokenToParticipantId.get(existingToken);
      if (existingId) {
        const existing = state.participants.get(existingId);
        if (existing) {
          existing.isConnected = true;
          if (nickname.trim()) existing.nickname = nickname.trim();
          if (existing.role === "ADMIN" && state.hostDisconnectTimer) {
            clearTimeout(state.hostDisconnectTimer);
            state.hostDisconnectTimer = undefined;
            state.hostGraceEndsAtMs = undefined;
          }
          return { state, participant: existing, guestToken: existingToken };
        }
      }
    }

    const id = crypto.randomUUID();
    const guestToken = crypto.randomBytes(16).toString("hex");
    const participant: Participant = {
      id,
      roomId: state.room.id,
      nickname: nickname.trim() || `Guest-${id.slice(0, 4)}`,
      role: "GUEST",
      tokensRemaining: 5,
      karmaScore: 0,
      isConnected: true,
      joinedAt: new Date().toISOString(),
    };

    state.participants.set(id, participant);
    state.guestTokenToParticipantId.set(guestToken, id);
    return { state, participant, guestToken };
  }

  setDisconnected(
    code: string,
    participantId: string,
    onGraceExpired?: () => void
  ): { state: InternalRoomState; isHost: boolean; graceEndsAtMs?: number; playbackPaused: boolean } | undefined {
    const state = this.getRoom(code);
    if (!state) return undefined;
    const p = state.participants.get(participantId);
    if (p) p.isConnected = false;

    const isHost = p?.role === "ADMIN";
    let playbackPaused = false;
    let graceEndsAtMs: number | undefined;

    if (isHost && state.room.status === "ACTIVE") {
      if (state.playback.isPlaying && state.room.playbackMode === "HOST_ONLY") {
        const nowMs = Date.now();
        state.playback.offsetSec =
          state.playback.offsetSec + (nowMs - state.playback.startedAtServerMs) / 1000;
        state.playback.isPlaying = false;
        state.playback.startedAtServerMs = nowMs;
        playbackPaused = true;
      }

      graceEndsAtMs = Date.now() + HOST_RECONNECT_GRACE_MS;
      state.hostGraceEndsAtMs = graceEndsAtMs;
      if (state.hostDisconnectTimer) clearTimeout(state.hostDisconnectTimer);
      state.hostDisconnectTimer = setTimeout(() => {
        state.hostDisconnectTimer = undefined;
        const host = state.participants.get(state.room.hostParticipantId);
        if (host && !host.isConnected && state.room.status === "ACTIVE") {
          onGraceExpired?.();
        }
      }, HOST_RECONNECT_GRACE_MS);
    }

    return { state, isHost, graceEndsAtMs, playbackPaused };
  }

  async addSong(
    code: string,
    participantId: string,
    urlOrId: string,
    overrides?: { title?: string; channelName?: string; durationSec?: number }
  ): Promise<{ item: QueueItem; startedPlaying: boolean; state: InternalRoomState } | { error: string }> {
    const state = this.getRoom(code);
    if (!state) return { error: "Room not found" };

    const participant = state.participants.get(participantId);
    if (!participant) return { error: "Participant not in room" };

    if (state.room.settings.queueLocked && participant.role !== "ADMIN") {
      return { error: "Queue is currently locked by the host" };
    }

    const videoId = extractYouTubeVideoId(urlOrId);
    if (!videoId) return { error: "Invalid YouTube video URL or ID" };

    const isDuplicate =
      state.playback.nowPlaying?.youtubeVideoId === videoId ||
      state.queue.some((q) => q.youtubeVideoId === videoId);
    if (isDuplicate) return { error: "That song is already in the queue" };

    const userQueuedCount = state.queue.filter((q) => q.addedByParticipantId === participantId).length;
    if (participant.role !== "ADMIN" && userQueuedCount >= state.room.settings.maxSongsPerUser) {
      return { error: `You can only have ${state.room.settings.maxSongsPerUser} songs in the queue at once` };
    }

    const [meta, skipSegments] = await Promise.all([
      !overrides?.title ? fetchYouTubeVideoDetails(videoId) : Promise.resolve(null),
      fetchSkipSegments(videoId),
    ]);
    if (meta && !meta.embeddable) {
      return { error: "This YouTube video cannot be embedded" };
    }
    if (meta && meta.isLive) {
      return { error: "Livestreams cannot be added to the queue" };
    }

    const durationSec = overrides?.durationSec ?? meta?.durationSec ?? 0;
    if (
      durationSec > 0 &&
      participant.role !== "ADMIN" &&
      durationSec > state.room.settings.maxSongDurationSec
    ) {
      return {
        error: `Song exceeds the room's max duration (${formatDuration(state.room.settings.maxSongDurationSec)})`,
      };
    }

    const item: QueueItem = {
      id: crypto.randomUUID(),
      roomId: state.room.id,
      youtubeVideoId: videoId,
      title: overrides?.title ?? meta?.title ?? `YouTube Track (${videoId})`,
      channelName: overrides?.channelName ?? meta?.channelName ?? "YouTube",
      thumbnailUrl: meta?.thumbnailUrl ?? getYouTubeThumbnail(videoId),
      durationSec,
      skipSegments,
      addedByParticipantId: participant.id,
      addedByNickname: participant.nickname,
      status: "QUEUED",
      netVotes: 0,
      votesByParticipant: {},
      addedAt: new Date().toISOString(),
    };

    let startedPlaying = false;
    if (!state.playback.nowPlaying) {
      item.status = "PLAYING";
      item.playedAt = new Date().toISOString();
      state.playback = {
        nowPlaying: item,
        isPlaying: true,
        startedAtServerMs: Date.now(),
        offsetSec: 0,
      };
      state.skipVotes.clear();
      startedPlaying = true;
    } else {
      state.queue = sortQueue([...state.queue, item]);
    }

    return { item, startedPlaying, state };
  }

  async importPlaylist(
    code: string,
    participantId: string,
    playlistUrlOrId: string
  ): Promise<
    { addedCount: number; skippedCount: number; startedPlaying: boolean; state: InternalRoomState } | { error: string }
  > {
    const state = this.getRoom(code);
    if (!state) return { error: "Room not found" };

    const participant = state.participants.get(participantId);
    if (!participant || participant.role !== "ADMIN") {
      return { error: "Only the host can import a playlist" };
    }

    const trimmed = playlistUrlOrId.trim();
    const playlistId = extractYouTubePlaylistId(trimmed) ?? (/^[a-zA-Z0-9_-]{10,}$/.test(trimmed) ? trimmed : null);
    if (!playlistId) {
      return { error: "Invalid YouTube playlist URL or ID" };
    }

    const { videos, error } = await fetchYouTubePlaylistVideos(playlistId, 25);
    if (error) return { error };

    const existingIds = new Set<string>(state.queue.map((q) => q.youtubeVideoId));
    if (state.playback.nowPlaying) {
      existingIds.add(state.playback.nowPlaying.youtubeVideoId);
    }

    const eligible = videos.filter((v) => {
      if (!v.embeddable || v.isLive) return false;
      if (existingIds.has(v.videoId)) return false;
      existingIds.add(v.videoId);
      return true;
    });

    const skippedCount = videos.length - eligible.length;
    if (eligible.length === 0) {
      return { error: "All videos in that playlist are already queued or unavailable" };
    }

    const segmentsList = await Promise.all(eligible.map((v) => fetchSkipSegments(v.videoId)));

    let startedPlaying = false;
    const baseTime = Date.now();
    eligible.forEach((v, index) => {
      const item: QueueItem = {
        id: crypto.randomUUID(),
        roomId: state.room.id,
        youtubeVideoId: v.videoId,
        title: v.title,
        channelName: v.channelName,
        thumbnailUrl: v.thumbnailUrl,
        durationSec: v.durationSec,
        skipSegments: segmentsList[index] ?? [],
        addedByParticipantId: participant.id,
        addedByNickname: participant.nickname,
        status: "QUEUED",
        netVotes: 0,
        votesByParticipant: {},
        addedAt: new Date(baseTime + index).toISOString(),
      };

      if (!state.playback.nowPlaying) {
        item.status = "PLAYING";
        item.playedAt = new Date().toISOString();
        state.playback = {
          nowPlaying: item,
          isPlaying: true,
          startedAtServerMs: Date.now(),
          offsetSec: 0,
        };
        state.skipVotes.clear();
        startedPlaying = true;
      } else {
        state.queue.push(item);
      }
    });

    state.queue = sortQueue(state.queue);
    return { addedCount: eligible.length, skippedCount, startedPlaying, state };
  }

  voteSong(
    code: string,
    participantId: string,
    queueItemId: string,
    delta: number
  ): { state: InternalRoomState; participantsChanged: boolean } | { error: string } {
    const state = this.getRoom(code);
    if (!state) return { error: "Room not found" };

    const voter = state.participants.get(participantId);
    if (!voter) return { error: "Participant not in room" };

    const item = state.queue.find((q) => q.id === queueItemId);
    if (!item) return { error: "Song not found in queue" };

    const submitter = state.participants.get(item.addedByParticipantId);
    let participantsChanged = false;

    if (state.room.votingMode === "TOKENS") {
      const spend = Math.floor(delta);
      if (spend <= 0) {
        return { error: "In Token mode, spend 1 or more Vibe Tokens to boost a track" };
      }
      if (voter.tokensRemaining < spend) {
        return { error: `Not enough Vibe Tokens (you have ${voter.tokensRemaining})` };
      }
      voter.tokensRemaining -= spend;
      item.votesByParticipant[participantId] = (item.votesByParticipant[participantId] ?? 0) + spend;
      participantsChanged = true;

      if (submitter && submitter.id !== voter.id) {
        submitter.karmaScore += spend * 2;
      }
    } else {
      const clamped = delta > 0 ? 1 : delta < 0 ? -1 : 0;
      const prevVote = item.votesByParticipant[participantId] ?? 0;
      let nextVote = clamped;

      if (clamped === 0 || clamped === prevVote) {
        delete item.votesByParticipant[participantId];
        nextVote = 0;
      } else {
        item.votesByParticipant[participantId] = clamped;
      }

      if (submitter && submitter.id !== voter.id && nextVote !== prevVote) {
        submitter.karmaScore = Math.max(0, submitter.karmaScore + (nextVote - prevVote) * 2);
        participantsChanged = true;
      }
    }

    item.netVotes = Object.values(item.votesByParticipant).reduce((sum, v) => sum + v, 0);
    state.queue = sortQueue(state.queue);
    return { state, participantsChanged };
  }

  removeSong(
    code: string,
    participantId: string,
    queueItemId: string
  ): { state: InternalRoomState } | { error: string } {
    const state = this.getRoom(code);
    if (!state) return { error: "Room not found" };
    const participant = state.participants.get(participantId);
    if (!participant) return { error: "Unauthorized" };

    const idx = state.queue.findIndex((q) => q.id === queueItemId);
    if (idx === -1) return { error: "Song not found in queue" };

    const target = state.queue[idx];
    if (participant.role !== "ADMIN" && target.addedByParticipantId !== participantId) {
      return { error: "Only the host or song submitter can remove this song" };
    }

    state.queue.splice(idx, 1);
    return { state };
  }

  advanceToNext(code: string, reason: "PLAYED" | "SKIPPED"): { state: InternalRoomState } | { error: string } {
    const state = this.getRoom(code);
    if (!state) return { error: "Room not found" };

    if (state.playback.nowPlaying) {
      state.playback.nowPlaying.status = reason;
      if (reason === "PLAYED") {
        const submitter = state.participants.get(state.playback.nowPlaying.addedByParticipantId);
        if (submitter) {
          submitter.karmaScore += 5;
        }
      }
      state.history.push(state.playback.nowPlaying);
    }

    state.skipVotes.clear();
    const next = state.queue.shift() ?? null;

    if (next) {
      next.status = "PLAYING";
      next.playedAt = new Date().toISOString();
      state.playback = {
        nowPlaying: next,
        isPlaying: true,
        startedAtServerMs: Date.now(),
        offsetSec: 0,
      };
    } else {
      state.playback = {
        nowPlaying: null,
        isPlaying: false,
        startedAtServerMs: Date.now(),
        offsetSec: 0,
      };
    }

    return { state };
  }

  controlPlayback(
    code: string,
    participantId: string,
    action: "play" | "pause" | "skip" | "seek" | "ended",
    offsetSec?: number
  ): { state: InternalRoomState } | { error: string } {
    const state = this.getRoom(code);
    if (!state) return { error: "Room not found" };
    const participant = state.participants.get(participantId);
    if (!participant || participant.role !== "ADMIN") {
      return { error: "Only the host can control playback" };
    }

    if (action === "skip") return this.advanceToNext(code, "SKIPPED");
    if (action === "ended") return this.advanceToNext(code, "PLAYED");

    const nowMs = Date.now();
    const currentPos = state.playback.isPlaying
      ? state.playback.offsetSec + (nowMs - state.playback.startedAtServerMs) / 1000
      : state.playback.offsetSec;

    if (action === "pause") {
      state.playback.isPlaying = false;
      state.playback.offsetSec = offsetSec ?? currentPos;
      state.playback.startedAtServerMs = nowMs;
    } else if (action === "play") {
      state.playback.isPlaying = true;
      state.playback.offsetSec = offsetSec ?? currentPos;
      state.playback.startedAtServerMs = nowMs;
    } else if (action === "seek" && typeof offsetSec === "number") {
      state.playback.offsetSec = Math.max(0, offsetSec);
      state.playback.startedAtServerMs = nowMs;
    }

    return { state };
  }

  castSkipVote(
    code: string,
    participantId: string,
    choice: "skip" | "keep"
  ): { state: InternalRoomState; skipped: boolean } | { error: string } {
    const state = this.getRoom(code);
    if (!state) return { error: "Room not found" };
    if (!state.playback.nowPlaying) return { error: "Nothing is currently playing" };

    state.skipVotes.set(participantId, choice);
    const skipState = this.getSkipState(state);

    if (skipState.skipCount - skipState.keepCount >= skipState.requiredNetSkips) {
      this.advanceToNext(code, "SKIPPED");
      return { state, skipped: true };
    }

    return { state, skipped: false };
  }

  updateSettings(
    code: string,
    participantId: string,
    updates: { playbackMode?: PlaybackMode; votingMode?: VotingMode; settings?: Partial<RoomSettings> }
  ): { state: InternalRoomState } | { error: string } {
    const state = this.getRoom(code);
    if (!state) return { error: "Room not found" };
    const participant = state.participants.get(participantId);
    if (!participant || participant.role !== "ADMIN") {
      return { error: "Only the host can update settings" };
    }

    if (updates.playbackMode) state.room.playbackMode = updates.playbackMode;
    if (updates.votingMode) state.room.votingMode = updates.votingMode;
    if (updates.settings) {
      state.room.settings = { ...state.room.settings, ...updates.settings };
    }
    return { state };
  }

  refillTokensForActiveRooms(): Array<{ code: string; participants: Participant[] }> {
    const updated: Array<{ code: string; participants: Participant[] }> = [];
    for (const [code, state] of this.rooms.entries()) {
      if (state.room.status !== "ACTIVE" || state.room.votingMode !== "TOKENS") continue;
      let changed = false;
      for (const p of state.participants.values()) {
        if (p.isConnected && p.tokensRemaining < 10) {
          p.tokensRemaining = Math.min(10, p.tokensRemaining + 1);
          changed = true;
        }
      }
      if (changed) {
        updated.push({ code, participants: [...state.participants.values()] });
      }
    }
    return updated;
  }

  endRoom(code: string, participantId: string): { wrapped: WrappedSummary; state: InternalRoomState } | { error: string } {
    const state = this.getRoom(code);
    if (!state) return { error: "Room not found" };
    const participant = state.participants.get(participantId);
    if (!participant || participant.role !== "ADMIN") {
      return { error: "Only the host can end the room" };
    }

    if (state.playback.nowPlaying) {
      state.playback.nowPlaying.status = "PLAYED";
      state.history.push(state.playback.nowPlaying);
      state.playback.nowPlaying = null;
      state.playback.isPlaying = false;
    }

    state.room.status = "ENDED";
    state.room.endedAt = new Date().toISOString();

    const played = state.history;
    const crowdFavorite = [...played].sort((a, b) => b.netVotes - a.netVotes)[0] ?? null;
    const topDj = [...state.participants.values()].sort((a, b) => b.karmaScore - a.karmaScore)[0] ?? null;

    const wrapped: WrappedSummary = {
      roomCode: state.room.code,
      roomName: state.room.name,
      totalSongsPlayed: played.length,
      totalDurationSec: played.reduce((sum, t) => sum + t.durationSec, 0),
      topDj: topDj ? { nickname: topDj.nickname, karmaScore: topDj.karmaScore } : null,
      crowdFavorite: crowdFavorite
        ? {
            title: crowdFavorite.title,
            youtubeVideoId: crowdFavorite.youtubeVideoId,
            netVotes: crowdFavorite.netVotes,
          }
        : null,
      playedTracks: played.map((t) => ({
        title: t.title,
        youtubeVideoId: t.youtubeVideoId,
        addedBy: t.addedByNickname,
      })),
    };

    return { wrapped, state };
  }

  getSkipState(state: InternalRoomState): SkipVoteState {
    let skipCount = 0;
    let keepCount = 0;
    for (const v of state.skipVotes.values()) {
      if (v === "skip") skipCount++;
      else keepCount++;
    }
    const connectedCount = Math.max(
      1,
      [...state.participants.values()].filter((p) => p.isConnected).length
    );
    const requiredNetSkips = Math.max(1, Math.ceil(connectedCount * state.room.settings.skipThresholdRatio));
    return { skipCount, keepCount, requiredNetSkips };
  }

  getSnapshot(state: InternalRoomState, self: Participant): RoomSnapshot {
    return {
      room: state.room,
      self,
      participants: [...state.participants.values()],
      playback: state.playback,
      queue: state.queue,
      skipState: this.getSkipState(state),
      serverNowMs: Date.now(),
    };
  }
}
