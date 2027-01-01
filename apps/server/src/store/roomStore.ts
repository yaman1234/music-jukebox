import crypto from "node:crypto";
import {
  extractYouTubePlaylistId,
  extractYouTubeVideoId,
  formatDuration,
  getMoodPresetById,
  getYouTubeThumbnail,
  sortQueue,
  sortQueueFairly,
  type ChatMessage,
  type OwnedRoomSummary,
  type OwnershipState,
  type Participant,
  type PlaybackMode,
  type PlaybackState,
  type QueueItem,
  type Room,
  type RoomSettings,
  type RoomSnapshot,
  type RoomStatus,
  type SkipVoteState,
  type VenueAnalytics,
  type VotingMode,
  type WrappedSummary,
} from "@vibequeue/shared";
import {
  fetchYouTubePlaylistVideos,
  fetchYouTubeVideoDetails,
} from "../services/youtube.js";
import { fetchSkipSegments } from "../services/sponsorblock.js";
import { getAutoDjRecommendations } from "../services/autodj.js";
import { buildVenueAnalytics } from "../services/analytics.js";
import type { HydratedRoomData, PostgresPersistence } from "../db/postgres.js";

const ORIGINAL_HOST_RECLAIM_MS = 15 * 60 * 1000; // 15 minutes
const EMPTY_ROOM_CLEANUP_MS = 24 * 60 * 60 * 1000; // 24 hours (only for 0-song empty rooms)
const NEW_VISIT_AFTER_MS = 30 * 60 * 1000; // a refresh or short drop is not a new visit
const NEW_ROOM_VISIBILITY_GRACE_MS = 60 * 1000; // 60 seconds for initial host socket connect

function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function isModerator(participant: Participant | undefined): boolean {
  return participant?.role === "ADMIN" || participant?.role === "CO_HOST";
}

interface ReturnAdvance {
  mysteryReveal?: { trackTitle: string; addedByNickname: string; bonusKarma: number };
  needsAutoDj: boolean;
}

/** Limits a position to the track length (when the length is known). */
function clampToTrack(playback: PlaybackState, positionSec: number): number {
  const durationSec = playback.nowPlaying?.durationSec ?? 0;
  const position = Math.max(0, positionSec);
  return durationSec > 0 ? Math.min(position, durationSec) : position;
}

/** Wall-clock estimate of the current position, never past the end of the track. */
function currentPositionSec(playback: PlaybackState, nowMs: number): number {
  const elapsedSec = playback.isPlaying ? (nowMs - playback.startedAtServerMs) / 1000 : 0;
  return clampToTrack(playback, playback.offsetSec + elapsedSec);
}

function hasReachedEnd(playback: PlaybackState, nowMs: number): boolean {
  const durationSec = playback.nowPlaying?.durationSec ?? 0;
  return durationSec > 0 && currentPositionSec(playback, nowMs) >= durationSec;
}

interface InternalRoomState {
  room: Room;
  passcodeHash?: string;
  staffPinHash?: string;
  ownerAccountId?: string;
  /** Signed-in account per participant; only for the current connection, never persisted */
  participantAccounts: Map<string, string>;
  visits: Array<{ participantId: string; atMs: number }>;
  participants: Map<string, Participant>;
  guestTokenToParticipantId: Map<string, string>;
  participantIdToTokenHash: Map<string, string>;
  bannedTokenHashes: Set<string>;
  queue: QueueItem[];
  pendingQueue: QueueItem[];
  history: QueueItem[];
  chatMessages: ChatMessage[];
  playback: PlaybackState;
  skipVotes: Map<string, "skip" | "keep">;
  staffAuthAttempts: Map<string, number[]>;
  originalHostId?: string;
  originalHostReclaimUntilMs?: number;
  emptySinceMs?: number;
  autoDjInFlight?: boolean;
}

const DEFAULT_SETTINGS: RoomSettings = {
  maxSongDurationSec: 0,
  maxSongsPerUser: 0,
  skipThresholdRatio: 0.4,
  queueLocked: false,
  sponsorBlockEnabled: true,
  autoDjEnabled: false,
  mysteryMode: false,
  keepActive: false,
  keepPlayingWhenEmpty: false,
  smoothFadeEnabled: false,
  unlisted: false,
  loopPlaylist: false,
  approvalRequired: false,
  fairRotation: false,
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
  private db?: PostgresPersistence;

  constructor(db?: PostgresPersistence) {
    this.db = db;
  }

  /** Applies the room's ordering rule. Every change to the queue goes through here. */
  private sortRoomQueue(state: InternalRoomState): void {
    if (!state.room.settings.fairRotation) {
      state.queue = sortQueue(state.queue);
      return;
    }
    const lastTurnMs = new Map<string, number>();
    const played = state.playback.nowPlaying
      ? [...state.history, state.playback.nowPlaying]
      : state.history;
    for (const item of played) {
      if (item.isAutoDj || item.status === "REMOVED" || !item.playedAt) continue;
      const playedMs = Date.parse(item.playedAt);
      if (playedMs > (lastTurnMs.get(item.addedByParticipantId) ?? 0)) {
        lastTurnMs.set(item.addedByParticipantId, playedMs);
      }
    }
    state.queue = sortQueueFairly(state.queue, lastTurnMs);
  }

  /** With a Staff PIN or an owner account, guests never become Host automatically. */
  private isHostLocked(state: InternalRoomState): boolean {
    return Boolean(state.staffPinHash || state.ownerAccountId);
  }

  private isOwner(state: InternalRoomState, participantId: string): boolean {
    return (
      state.ownerAccountId !== undefined &&
      state.participantAccounts.get(participantId) === state.ownerAccountId
    );
  }

  private ownershipOf(state: InternalRoomState, participant: Participant): OwnershipState {
    return {
      isOwner: this.isOwner(state, participant.id),
      // The creator's record is written together with the room, so the timestamps match exactly
      canClaimOwnership:
        !state.ownerAccountId && participant.joinedAt === state.room.createdAt,
    };
  }

  private recordReturnVisit(state: InternalRoomState, participant: Participant): void {
    if (participant.nickname === "TV Display") return;
    const now = Date.now();
    let lastMs = Date.parse(participant.joinedAt);
    for (const visit of state.visits) {
      if (visit.participantId === participant.id) lastMs = Math.max(lastMs, visit.atMs);
    }
    if (now - lastMs < NEW_VISIT_AFTER_MS) return;
    state.visits.push({ participantId: participant.id, atMs: now });
    this.db?.saveVisit(state.room.id, participant.id, now);
  }

  private hydrateState(entry: HydratedRoomData): InternalRoomState {
    const participants = new Map<string, Participant>();
    const guestTokenToParticipantId = new Map<string, string>();
    const participantIdToTokenHash = new Map<string, string>();

    for (const { participant, guestTokenHash } of entry.participants) {
      // Normalize stale DB state so at most ONE participant (room.hostParticipantId) is ADMIN
      if (participant.role === "ADMIN" && participant.id !== entry.room.hostParticipantId) {
        participant.role = "CO_HOST";
        this.db?.saveParticipant(participant, guestTokenHash);
      } else if (participant.id === entry.room.hostParticipantId && participant.role !== "ADMIN") {
        participant.role = "ADMIN";
        this.db?.saveParticipant(participant, guestTokenHash);
      }
      participants.set(participant.id, participant);
      guestTokenToParticipantId.set(guestTokenHash, participant.id);
      participantIdToTokenHash.set(participant.id, guestTokenHash);
    }

    let playingItem = entry.items.find((i) => i.status === "PLAYING") ?? null;
    const queuedItems = sortQueue(entry.items.filter((i) => i.status === "QUEUED"));
    const pendingItems = entry.items.filter((i) => i.status === "PENDING");
    const historyItems = entry.items.filter(
      (i) => i.status === "PLAYED" || i.status === "SKIPPED" || i.status === "REMOVED"
    );

    // Self-heal: if no track is PLAYING but queued tracks exist, promote the top track
    if (!playingItem && queuedItems.length > 0) {
      playingItem = queuedItems.shift() ?? null;
      if (playingItem) {
        playingItem.status = "PLAYING";
        playingItem.playedAt = playingItem.playedAt ?? new Date().toISOString();
        this.db?.saveQueueItem(playingItem);
      }
    }

    const state: InternalRoomState = {
      room: entry.room,
      passcodeHash: entry.passcodeHash,
      staffPinHash: entry.staffPinHash,
      ownerAccountId: entry.ownerAccountId,
      participantAccounts: new Map(),
      visits: entry.visits,
      participants,
      guestTokenToParticipantId,
      participantIdToTokenHash,
      bannedTokenHashes: new Set(),
      queue: queuedItems,
      pendingQueue: pendingItems,
      history: historyItems,
      chatMessages: [],
      playback: {
        nowPlaying: playingItem,
        isPlaying: false,
        startedAtServerMs: Date.now(),
        offsetSec: 0,
      },
      skipVotes: new Map(),
      staffAuthAttempts: new Map(),
      emptySinceMs: Date.now(),
    };

    this.sortRoomQueue(state);
    this.rooms.set(entry.room.code, state);
    return state;
  }

  async hydrateFromDatabase(): Promise<number> {
    if (!this.db?.enabled) return 0;
    const hydrated = await this.db.loadActiveRooms();
    for (const entry of hydrated) {
      this.hydrateState(entry);
    }
    return hydrated.length;
  }

  async ensureRoomLoaded(code: string): Promise<InternalRoomState | undefined> {
    const upper = code.toUpperCase();
    const existing = this.rooms.get(upper);
    if (existing) return existing;
    if (!this.db?.enabled) return undefined;

    const fromDb = await this.db.loadRoomByCode(upper);
    if (!fromDb || fromDb.room.status !== "ACTIVE") return undefined;
    return this.hydrateState(fromDb);
  }

  createRoom(
    roomName: string,
    hostNickname: string,
    options?: {
      passcode?: string;
      moodPresetId?: string;
      customCode?: string;
      isPersonal?: boolean;
      ownerAccountId?: string;
    }
  ): { room: Room; host: Participant; hostToken: string } {
    let code: string;
    const rawCustom = options?.customCode?.trim();
    if (rawCustom) {
      const normalized = rawCustom
        .toUpperCase()
        .replace(/[^A-Z0-9-]+/g, "-")
        .replace(/^-+|-+$/g, "");
      if (normalized.length < 3 || normalized.length > 20) {
        throw new Error("Custom room code must be 3 to 20 letters, numbers, or hyphens");
      }
      if (this.rooms.has(normalized)) {
        throw new Error(`Room code "${normalized}" is already taken — try another code`);
      }
      code = normalized;
    } else {
      code = generateRoomCode();
      while (this.rooms.has(code)) {
        code = generateRoomCode();
      }
    }

    const roomId = crypto.randomUUID();
    const hostId = crypto.randomUUID();
    const hostToken = crypto.randomBytes(16).toString("hex");
    const hostTokenHash = hashToken(hostToken);
    const cleanPasscode = options?.passcode?.trim();
    const passcodeHash = cleanPasscode ? hashToken(cleanPasscode) : undefined;
    const now = new Date().toISOString();
    const isPersonal = Boolean(options?.isPersonal);

    const room: Room = {
      id: roomId,
      code,
      name: roomName.trim().slice(0, 80) || (isPersonal ? "My Playlist" : "Untitled Party"),
      hostParticipantId: hostId,
      playbackMode: "HOST_ONLY",
      votingMode: "CLASSIC",
      settings: {
        ...DEFAULT_SETTINGS,
        ...(isPersonal
          ? { unlisted: true, loopPlaylist: true, autoDjEnabled: false }
          : {}),
      },
      hasPasscode: Boolean(passcodeHash),
      hasStaffPin: false,
      hasOwner: Boolean(options?.ownerAccountId),
      status: "ACTIVE",
      createdAt: now,
    };

    const host: Participant = {
      id: hostId,
      roomId,
      nickname: hostNickname.trim().slice(0, 32) || "Host",
      role: "ADMIN",
      tokensRemaining: 5,
      karmaScore: 0,
      isConnected: false,
      joinedAt: now,
    };

    const state: InternalRoomState = {
      room,
      passcodeHash,
      ownerAccountId: options?.ownerAccountId,
      participantAccounts: new Map(),
      visits: [],
      participants: new Map([[hostId, host]]),
      guestTokenToParticipantId: new Map([[hostTokenHash, hostId]]),
      participantIdToTokenHash: new Map([[hostId, hostTokenHash]]),
      bannedTokenHashes: new Set(),
      queue: [],
      pendingQueue: [],
      history: [],
      chatMessages: [],
      playback: {
        nowPlaying: null,
        isPlaying: false,
        startedAtServerMs: Date.now(),
        offsetSec: 0,
      },
      skipVotes: new Map(),
      staffAuthAttempts: new Map(),
    };

    const preset = getMoodPresetById(options?.moodPresetId);
    if (preset) {
      room.settings.autoDjLanguage = preset.autoDj.language;
      room.settings.autoDjGenre = preset.autoDj.genre;
      room.settings.autoDjArtists = preset.autoDj.artists;
      if (!isPersonal) {
        room.settings.autoDjEnabled = true;
      }

      const baseTime = Date.now();
      preset.tracks.forEach((track, idx) => {
        const item: QueueItem = {
          id: crypto.randomUUID(),
          roomId,
          youtubeVideoId: track.youtubeVideoId,
          title: track.title,
          channelName: track.channelName,
          thumbnailUrl: getYouTubeThumbnail(track.youtubeVideoId),
          durationSec: track.durationSec,
          skipSegments: [],
          addedByParticipantId: hostId,
          addedByNickname: `${preset.emoji} ${preset.name}`,
          status: "QUEUED",
          netVotes: 0,
          votesByParticipant: {},
          addedAt: new Date(baseTime + idx).toISOString(),
        };
        if (!state.playback.nowPlaying) {
          item.status = "PLAYING";
          item.playedAt = now;
          state.playback = {
            nowPlaying: item,
            isPlaying: true,
            startedAtServerMs: baseTime,
            offsetSec: 0,
          };
        } else {
          state.queue.push(item);
        }
      });
    }

    this.rooms.set(code, state);
    this.db?.saveRoom(room, passcodeHash);
    if (state.ownerAccountId) this.db?.saveRoomOwner(roomId, state.ownerAccountId);
    this.db?.saveParticipant(host, hostTokenHash);
    if (state.playback.nowPlaying) this.db?.saveQueueItem(state.playback.nowPlaying);
    for (const q of state.queue) this.db?.saveQueueItem(q);
    return { room, host, hostToken };
  }

  getRoom(code: string): InternalRoomState | undefined {
    return this.rooms.get(code.toUpperCase());
  }

  joinRoom(
    code: string,
    nickname: string,
    existingToken?: string,
    passcode?: string,
    accountId?: string
  ):
    | {
        state: InternalRoomState;
        participant: Participant;
        guestToken: string;
        autoClaimedHost?: boolean;
        reclaimedHost?: boolean;
        /** Set when the track had already run out while no host was connected */
        advancedOnReturn?: ReturnAdvance;
      }
    | { error: string } {
    const state = this.getRoom(code);
    if (!state) return { error: "Room not found" };
    if (state.room.status === "ENDED") return { error: "This room has already ended" };

    const cleanNick = nickname.trim().slice(0, 32);
    const hadConnectedHost = [...state.participants.values()].some(
      (p) => p.role === "ADMIN" && p.isConnected
    );

    const isOwner = accountId !== undefined && accountId === state.ownerAccountId;
    const linkAccount = (participant: Participant) => {
      if (accountId) state.participantAccounts.set(participant.id, accountId);
      else state.participantAccounts.delete(participant.id);
    };
    // While somebody else is hosting, the owner joins as Co-Host so that opening the room on a
    // second device never takes the music away from the venue's speaker. They can take over by choice.
    const giveOwnerAccess = (participant: Participant) => {
      if (isOwner && participant.role === "GUEST") participant.role = "CO_HOST";
    };

    const promoteToHost = (participant: Participant, tokenHash: string) => {
      // Guarantee at most one ADMIN in the room
      for (const p of state.participants.values()) {
        if (p.id !== participant.id && p.role === "ADMIN") {
          p.role = "CO_HOST";
          const oldHash = state.participantIdToTokenHash.get(p.id);
          if (oldHash) this.db?.saveParticipant(p, oldHash);
        }
      }
      participant.role = "ADMIN";
      state.room.hostParticipantId = participant.id;
      this.db?.saveParticipant(participant, tokenHash);
      this.db?.saveRoom(state.room, state.passcodeHash, state.staffPinHash);
    };

    const maybeAutoClaimHost = (participant: Participant, tokenHash: string): boolean => {
      if (participant.role === "ADMIN" || participant.nickname === "TV Display") return false;
      // Venue Lock: with a Staff PIN or an owner, random guests can NEVER auto-claim Host
      if (this.isHostLocked(state) && !isOwner && participant.role !== "CO_HOST") return false;
      const currentHost = state.participants.get(state.room.hostParticipantId);
      if (currentHost?.isConnected && currentHost.nickname !== "TV Display") return false;

      // Remember original host for 15-minute reclaim window if not already set
      if (!state.originalHostId && currentHost) {
        state.originalHostId = currentHost.id;
        state.originalHostReclaimUntilMs = Date.now() + ORIGINAL_HOST_RECLAIM_MS;
      }
      promoteToHost(participant, tokenHash);
      if (isOwner) {
        state.originalHostId = undefined;
        state.originalHostReclaimUntilMs = undefined;
      }
      return true;
    };

    if (existingToken) {
      const existingHash = hashToken(existingToken);
      if (state.bannedTokenHashes.has(existingHash) && !isOwner) {
        return { error: "You have been removed from this room by the host" };
      }
      const existingId = state.guestTokenToParticipantId.get(existingHash);
      if (existingId) {
        const existing = state.participants.get(existingId);
        if (existing) {
          if (!existing.isConnected) this.recordReturnVisit(state, existing);
          existing.isConnected = true;
          linkAccount(existing);
          state.emptySinceMs = undefined;
          if (cleanNick) existing.nickname = cleanNick;

          // If the original Host returns within 15 minutes, restore them as Host
          let reclaimedHost = false;
          if (
            state.originalHostId === existing.id &&
            state.originalHostReclaimUntilMs &&
            Date.now() <= state.originalHostReclaimUntilMs
          ) {
            if (existing.role !== "ADMIN") {
              promoteToHost(existing, existingHash);
              reclaimedHost = true;
            }
            state.originalHostId = undefined;
            state.originalHostReclaimUntilMs = undefined;
          } else if (existing.role === "ADMIN") {
            state.originalHostId = undefined;
            state.originalHostReclaimUntilMs = undefined;
          }

          const autoClaimedHost = reclaimedHost
            ? false
            : maybeAutoClaimHost(existing, existingHash);
          giveOwnerAccess(existing);
          this.db?.saveParticipant(existing, existingHash);
          const advancedOnReturn = hadConnectedHost
            ? undefined
            : this.advanceIfFinishedWhileAway(state, existing);
          return {
            state,
            participant: existing,
            guestToken: existingToken,
            autoClaimedHost,
            reclaimedHost,
            advancedOnReturn,
          };
        }
      }
    }

    if (state.passcodeHash && !isOwner) {
      const provided = passcode?.trim();
      if (!provided) {
        return { error: "PASSCODE_REQUIRED" };
      }
      if (hashToken(provided) !== state.passcodeHash) {
        return { error: "Invalid room passcode" };
      }
    }

    const id = crypto.randomUUID();
    const guestToken = crypto.randomBytes(16).toString("hex");
    const guestTokenHash = hashToken(guestToken);
    const participant: Participant = {
      id,
      roomId: state.room.id,
      nickname: cleanNick || `Guest-${id.slice(0, 4)}`,
      role: "GUEST",
      tokensRemaining: 5,
      karmaScore: 0,
      isConnected: true,
      joinedAt: new Date().toISOString(),
    };

    state.participants.set(id, participant);
    state.guestTokenToParticipantId.set(guestTokenHash, id);
    state.participantIdToTokenHash.set(id, guestTokenHash);
    state.emptySinceMs = undefined;

    linkAccount(participant);
    const autoClaimedHost = maybeAutoClaimHost(participant, guestTokenHash);
    giveOwnerAccess(participant);
    this.db?.saveParticipant(participant, guestTokenHash);
    const advancedOnReturn = hadConnectedHost
      ? undefined
      : this.advanceIfFinishedWhileAway(state, participant);
    return { state, participant, guestToken, autoClaimedHost, advancedOnReturn };
  }

  /**
   * With no host connected nobody reports "ended", so the clock can run past the track.
   * Move on when a host is back, keeping the room paused if it was paused.
   */
  private advanceIfFinishedWhileAway(
    state: InternalRoomState,
    participant: Participant
  ): ReturnAdvance | undefined {
    if (participant.role !== "ADMIN" || !hasReachedEnd(state.playback, Date.now())) return undefined;
    const wasPlaying = state.playback.isPlaying;
    const res = this.advanceToNext(state.room.code, "PLAYED");
    if ("error" in res) return undefined;
    if (!wasPlaying) state.playback.isPlaying = false;
    return { mysteryReveal: res.mysteryReveal, needsAutoDj: res.needsAutoDj };
  }

  attachAccount(
    code: string,
    participantId: string,
    accountId: string | undefined
  ): { state: InternalRoomState; ownership: OwnershipState } | { error: string } {
    const state = this.getRoom(code);
    const participant = state?.participants.get(participantId);
    if (!state || !participant) return { error: "Participant not in room" };
    if (accountId) state.participantAccounts.set(participantId, accountId);
    else state.participantAccounts.delete(participantId);
    if (this.isOwner(state, participantId) && participant.role === "GUEST") {
      participant.role = "CO_HOST";
      this.persistParticipant(state, participant);
    }
    return { state, ownership: this.ownershipOf(state, participant) };
  }

  claimOwnership(
    code: string,
    participantId: string
  ): { state: InternalRoomState; ownership: OwnershipState } | { error: string } {
    const state = this.getRoom(code);
    const participant = state?.participants.get(participantId);
    if (!state || !participant) return { error: "Participant not in room" };
    const accountId = state.participantAccounts.get(participantId);
    if (!accountId) return { error: "Sign in first" };
    if (state.ownerAccountId) return { error: "This room already belongs to an account" };
    if (!this.ownershipOf(state, participant).canClaimOwnership) {
      return { error: "Only the person who created this room can link it to an account" };
    }
    state.ownerAccountId = accountId;
    state.room.hasOwner = true;
    this.db?.saveRoomOwner(state.room.id, accountId);
    if (participant.role === "GUEST") {
      participant.role = "CO_HOST";
      this.persistParticipant(state, participant);
    }
    return { state, ownership: this.ownershipOf(state, participant) };
  }

  takeHost(
    code: string,
    participantId: string
  ): { state: InternalRoomState; participant: Participant } | { error: string } {
    const state = this.getRoom(code);
    const participant = state?.participants.get(participantId);
    if (!state || !participant) return { error: "Participant not in room" };
    if (!this.isOwner(state, participantId)) {
      return { error: "Only the room owner can take over as Host" };
    }
    for (const p of state.participants.values()) {
      if (p.id !== participant.id && p.role === "ADMIN") {
        p.role = "CO_HOST";
        this.persistParticipant(state, p);
      }
    }
    participant.role = "ADMIN";
    state.room.hostParticipantId = participant.id;
    state.originalHostId = undefined;
    state.originalHostReclaimUntilMs = undefined;
    this.persistParticipant(state, participant);
    this.db?.saveRoom(state.room, state.passcodeHash, state.staffPinHash);
    return { state, participant };
  }

  private persistParticipant(state: InternalRoomState, participant: Participant): void {
    const tokenHash = state.participantIdToTokenHash.get(participant.id);
    if (tokenHash) this.db?.saveParticipant(participant, tokenHash);
  }

  /** In-memory equivalent of the database lookup, for servers without PostgreSQL. */
  listOwnedRooms(accountId: string): OwnedRoomSummary[] {
    return [...this.rooms.values()]
      .filter((s) => s.ownerAccountId === accountId)
      .map(({ room }) => ({
        code: room.code,
        name: room.name,
        status: room.status,
        isPersonal: Boolean(room.settings.unlisted),
        createdAt: room.createdAt,
      }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  getAnalytics(
    code: string,
    participantId: string,
    rangeDays: number,
    timeZone: string
  ): { analytics: VenueAnalytics } | { error: string } {
    const state = this.getRoom(code);
    const participant = state?.participants.get(participantId);
    if (!state || !participant) return { error: "Participant not in room" };
    const allowed = state.ownerAccountId
      ? this.isOwner(state, participantId)
      : participant.role === "ADMIN";
    if (!allowed) {
      return {
        error: state.ownerAccountId
          ? "Only the room owner can see analytics"
          : "Only the host can see analytics",
      };
    }
    const firstVisits = [...state.participants.values()]
      .filter((p) => p.nickname !== "TV Display")
      .map((p) => Date.parse(p.joinedAt));
    return {
      analytics: buildVenueAnalytics({
        tracks: state.history,
        visitTimesMs: [...firstVisits, ...state.visits.map((v) => v.atMs)],
        rangeDays,
        timeZone,
      }),
    };
  }

  setDisconnected(
    code: string,
    participantId: string
  ):
    | {
        state: InternalRoomState;
        isHost: boolean;
        transferredTo?: Participant;
        playbackPaused: boolean;
      }
    | undefined {
    const state = this.getRoom(code);
    if (!state) return undefined;
    const p = state.participants.get(participantId);
    if (p) p.isConnected = false;

    const isHost = p?.role === "ADMIN";
    let playbackPaused = false;
    let transferredTo: Participant | undefined;

    if (isHost && state.room.status === "ACTIVE") {
      // Preserve the original host's 15-minute reclaim window (unless a previous original host's window is still active)
      const nowMs = Date.now();
      const reclaimActive =
        Boolean(state.originalHostId) &&
        Boolean(state.originalHostReclaimUntilMs) &&
        nowMs <= state.originalHostReclaimUntilMs!;
      if (!reclaimActive && p) {
        state.originalHostId = p.id;
        state.originalHostReclaimUntilMs = nowMs + ORIGINAL_HOST_RECLAIM_MS;
      }

      // Immediately transfer Host to a connected Co-Host or earliest connected Guest
      const transferred = this.autoTransferHost(code);
      if (transferred) {
        transferredTo = transferred.newHost;
      } else if (
        state.playback.isPlaying &&
        state.room.playbackMode === "HOST_ONLY" &&
        !state.room.settings.keepPlayingWhenEmpty
      ) {
        state.playback.offsetSec = currentPositionSec(state.playback, nowMs);
        state.playback.isPlaying = false;
        state.playback.startedAtServerMs = nowMs;
        playbackPaused = true;
      }
    }

    const remainingOnline = [...state.participants.values()].filter((x) => x.isConnected).length;
    if (remainingOnline === 0) {
      state.emptySinceMs = Date.now();
    }

    return { state, isHost, transferredTo, playbackPaused };
  }

  /**
   * Idle != Ended: rooms with songs or played history stay ACTIVE (rejoinable daily via code/QR/Recent Parties).
   * Only completely empty rooms (0 users AND 0 songs ever added) auto-end after 24 hours.
   */
  cleanupAbandonedRooms(maxEmptyMs = EMPTY_ROOM_CLEANUP_MS): string[] {
    const now = Date.now();
    const endedCodes: string[] = [];

    for (const [code, state] of this.rooms.entries()) {
      if (state.room.status !== "ACTIVE") continue;
      if (state.room.settings.keepActive) continue;
      if (state.room.settings.keepPlayingWhenEmpty && state.playback.isPlaying) continue;
      const onlineCount = [...state.participants.values()].filter((p) => p.isConnected).length;
      if (onlineCount > 0) {
        state.emptySinceMs = undefined;
        continue;
      }

      const hasAnySongs =
        Boolean(state.playback.nowPlaying) || state.queue.length > 0 || state.history.length > 0;
      if (hasAnySongs) {
        continue;
      }

      const emptySince = state.emptySinceMs ?? new Date(state.room.createdAt).getTime();
      if (now - emptySince >= maxEmptyMs) {
        state.room.status = "ENDED";
        state.room.endedAt = new Date(now).toISOString();
        this.db?.saveRoom(state.room, state.passcodeHash, state.staffPinHash);
        endedCodes.push(code);
      }
    }

    return endedCodes;
  }

  /**
   * Advances tracks server-side for rooms with keepPlayingWhenEmpty enabled
   * when no active Host player has reported track end yet.
   */
  advanceUnattendedRooms(nowMs = Date.now()): Array<{
    code: string;
    state: InternalRoomState;
    mysteryReveal?: { trackTitle: string; addedByNickname: string; bonusKarma: number };
    needsAutoDj: boolean;
  }> {
    const advanced: Array<{
      code: string;
      state: InternalRoomState;
      mysteryReveal?: { trackTitle: string; addedByNickname: string; bonusKarma: number };
      needsAutoDj: boolean;
    }> = [];

    for (const [code, state] of this.rooms.entries()) {
      if (state.room.status !== "ACTIVE") continue;
      if (!state.room.settings.keepPlayingWhenEmpty) continue;
      if (!state.playback.isPlaying || !state.playback.nowPlaying) continue;

      const dur = state.playback.nowPlaying.durationSec;
      if (dur <= 0) continue;

      const elapsed =
        state.playback.offsetSec + Math.max(0, (nowMs - state.playback.startedAtServerMs) / 1000);
      if (elapsed >= dur + 2) {
        const res = this.advanceToNext(code, "PLAYED");
        if (!("error" in res)) {
          advanced.push({
            code,
            state: res.state,
            mysteryReveal: res.mysteryReveal,
            needsAutoDj: res.needsAutoDj,
          });
        }
      }
    }

    return advanced;
  }

  async addSong(
    code: string,
    participantId: string,
    urlOrId: string,
    overrides?: { title?: string; channelName?: string; durationSec?: number; dedication?: string }
  ): Promise<
    { item: QueueItem; startedPlaying: boolean; pendingApproval?: boolean; state: InternalRoomState } | { error: string }
  > {
    const state = this.getRoom(code);
    if (!state) return { error: "Room not found" };

    const participant = state.participants.get(participantId);
    if (!participant) return { error: "Participant not in room" };

    if (state.room.settings.queueLocked && !isModerator(participant)) {
      return { error: "Queue is currently locked by the host" };
    }

    const videoId = extractYouTubeVideoId(urlOrId);
    if (!videoId) return { error: "Invalid YouTube video URL or ID" };

    const isDuplicate =
      state.playback.nowPlaying?.youtubeVideoId === videoId ||
      state.queue.some((q) => q.youtubeVideoId === videoId) ||
      state.pendingQueue.some((q) => q.youtubeVideoId === videoId);
    if (isDuplicate) return { error: "That song is already playing, queued, or pending approval" };

    const userQueuedCount = state.queue.filter((q) => q.addedByParticipantId === participantId).length;
    if (
      !isModerator(participant) &&
      state.room.settings.maxSongsPerUser > 0 &&
      userQueuedCount >= state.room.settings.maxSongsPerUser
    ) {
      return { error: `You can only have ${state.room.settings.maxSongsPerUser} songs in the queue at once` };
    }

    const [meta, skipSegments] = await Promise.all([
      fetchYouTubeVideoDetails(videoId),
      fetchSkipSegments(videoId),
    ]);
    if (meta && !meta.embeddable) {
      return { error: "This YouTube video cannot be embedded" };
    }
    if (meta && meta.isLive) {
      return { error: "Livestreams cannot be added to the queue" };
    }

    const durationSec = meta?.durationSec || overrides?.durationSec || 0;
    if (
      durationSec > 0 &&
      !isModerator(participant) &&
      state.room.settings.maxSongDurationSec > 0 &&
      durationSec > state.room.settings.maxSongDurationSec
    ) {
      return {
        error: `Song exceeds the room's max duration (${formatDuration(state.room.settings.maxSongDurationSec)})`,
      };
    }

    const cleanDedication = overrides?.dedication?.trim().slice(0, 120) || undefined;

    const item: QueueItem = {
      id: crypto.randomUUID(),
      roomId: state.room.id,
      youtubeVideoId: videoId,
      title: meta?.title ?? overrides?.title ?? `YouTube Track (${videoId})`,
      channelName: meta?.channelName ?? overrides?.channelName ?? "YouTube",
      thumbnailUrl: meta?.thumbnailUrl ?? getYouTubeThumbnail(videoId),
      durationSec,
      skipSegments,
      addedByParticipantId: participant.id,
      addedByNickname: participant.nickname,
      dedication: cleanDedication,
      status: "QUEUED",
      netVotes: 0,
      votesByParticipant: {},
      addedAt: new Date().toISOString(),
    };

    // Venue Approval Queue: guest requests wait for Host/Co-Host approval
    if (state.room.settings.approvalRequired && !isModerator(participant)) {
      item.status = "PENDING";
      state.pendingQueue.push(item);
      this.db?.saveQueueItem(item);
      return { item, startedPlaying: false, pendingApproval: true, state };
    }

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
      state.queue.push(item);
      this.sortRoomQueue(state);
    }

    this.db?.saveQueueItem(item);
    return { item, startedPlaying, state };
  }

  approvePendingSong(
    code: string,
    actorId: string,
    queueItemId: string
  ): { item: QueueItem; startedPlaying: boolean; state: InternalRoomState } | { error: string } {
    const state = this.getRoom(code);
    if (!state) return { error: "Room not found" };
    const actor = state.participants.get(actorId);
    if (!actor || !isModerator(actor)) {
      return { error: "Only the host or co-host can approve songs" };
    }
    const idx = state.pendingQueue.findIndex((i) => i.id === queueItemId);
    if (idx === -1) return { error: "Pending song not found" };

    const [item] = state.pendingQueue.splice(idx, 1);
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
      item.status = "QUEUED";
      state.queue.push(item);
      this.sortRoomQueue(state);
    }

    this.db?.saveQueueItem(item);
    return { item, startedPlaying, state };
  }

  rejectPendingSong(
    code: string,
    actorId: string,
    queueItemId: string
  ): { rejectedItem: QueueItem; state: InternalRoomState } | { error: string } {
    const state = this.getRoom(code);
    if (!state) return { error: "Room not found" };
    const actor = state.participants.get(actorId);
    if (!actor || !isModerator(actor)) {
      return { error: "Only the host or co-host can reject songs" };
    }
    const idx = state.pendingQueue.findIndex((i) => i.id === queueItemId);
    if (idx === -1) return { error: "Pending song not found" };

    const [rejectedItem] = state.pendingQueue.splice(idx, 1);
    rejectedItem.status = "REMOVED";
    state.history.push(rejectedItem);
    this.db?.saveQueueItem(rejectedItem);
    return { rejectedItem, state };
  }

  setStaffPin(
    code: string,
    actorId: string,
    newPin: string
  ): { state: InternalRoomState; hasStaffPin: boolean } | { error: string } {
    const state = this.getRoom(code);
    if (!state) return { error: "Room not found" };
    const actor = state.participants.get(actorId);
    if (!actor || actor.role !== "ADMIN") {
      return { error: "Only the room host can set or change the Staff PIN" };
    }

    const cleaned = (newPin ?? "").trim();
    if (!cleaned) {
      state.staffPinHash = undefined;
      state.room.hasStaffPin = false;
      this.db?.saveRoom(state.room, state.passcodeHash, undefined);
      return { state, hasStaffPin: false };
    }

    if (cleaned.length < 4 || cleaned.length > 16) {
      return { error: "Staff PIN must be 4 to 16 characters" };
    }

    state.staffPinHash = hashToken(cleaned);
    state.room.hasStaffPin = true;
    this.db?.saveRoom(state.room, state.passcodeHash, state.staffPinHash);
    return { state, hasStaffPin: true };
  }

  authenticateStaff(
    code: string,
    participantId: string,
    staffPin: string,
    desiredRole: "ADMIN" | "CO_HOST"
  ): { state: InternalRoomState; participant: Participant } | { error: string } {
    const state = this.getRoom(code);
    if (!state) return { error: "Room not found" };
    if (!state.staffPinHash) {
      return { error: "This room does not have a Staff PIN enabled" };
    }
    const participant = state.participants.get(participantId);
    if (!participant) return { error: "Participant not found in room" };

    // Rate limit: max 5 failed attempts per 60 seconds per participant
    const now = Date.now();
    const recent = (state.staffAuthAttempts.get(participantId) ?? []).filter((t) => now - t < 60_000);
    if (recent.length >= 5) {
      return { error: "Too many PIN attempts — please wait a minute and try again" };
    }

    const provided = staffPin.trim();
    if (!provided || hashToken(provided) !== state.staffPinHash) {
      recent.push(now);
      state.staffAuthAttempts.set(participantId, recent);
      return { error: "Invalid Staff PIN" };
    }

    state.staffAuthAttempts.delete(participantId);
    const tokenHash = state.participantIdToTokenHash.get(participant.id);

    if (desiredRole === "ADMIN") {
      for (const p of state.participants.values()) {
        if (p.id !== participant.id && p.role === "ADMIN") {
          p.role = "CO_HOST";
          const oldHash = state.participantIdToTokenHash.get(p.id);
          if (oldHash) this.db?.saveParticipant(p, oldHash);
        }
      }
      participant.role = "ADMIN";
      state.room.hostParticipantId = participant.id;
      state.originalHostId = undefined;
      state.originalHostReclaimUntilMs = undefined;
      if (tokenHash) this.db?.saveParticipant(participant, tokenHash);
      this.db?.saveRoom(state.room, state.passcodeHash, state.staffPinHash);
    } else {
      if (participant.role !== "ADMIN") {
        participant.role = "CO_HOST";
        if (tokenHash) this.db?.saveParticipant(participant, tokenHash);
      }
    }

    return { state, participant };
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
    if (!participant || !isModerator(participant)) {
      return { error: "Only the host or co-host can import a playlist" };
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
      this.db?.saveQueueItem(item);
    });

    this.sortRoomQueue(state);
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

    if (!Number.isFinite(delta)) {
      return { error: "Invalid vote value" };
    }

    if (state.room.votingMode === "TOKENS") {
      const spend = Math.floor(delta);
      if (spend <= 0 || spend > 10) {
        return { error: "In Token mode, spend between 1 and 10 Vibe Tokens to boost a track" };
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
    this.sortRoomQueue(state);
    this.db?.saveQueueItem(item);
    if (participantsChanged) {
      const voterHash = state.participantIdToTokenHash.get(voter.id);
      if (voterHash) this.db?.saveParticipant(voter, voterHash);
      if (submitter) {
        const subHash = state.participantIdToTokenHash.get(submitter.id);
        if (subHash) this.db?.saveParticipant(submitter, subHash);
      }
    }
    return { state, participantsChanged };
  }

  removeSong(
    code: string,
    participantId: string,
    queueItemId: string
  ): { state: InternalRoomState; removedItem: QueueItem } | { error: string } {
    const state = this.getRoom(code);
    if (!state) return { error: "Room not found" };
    const participant = state.participants.get(participantId);
    if (!participant) return { error: "Unauthorized" };

    const idx = state.queue.findIndex((q) => q.id === queueItemId);
    if (idx === -1) return { error: "Song not found in queue" };

    const target = state.queue[idx];
    if (!isModerator(participant) && target.addedByParticipantId !== participantId) {
      return { error: "Only the host, co-host, or song submitter can remove this song" };
    }

    state.queue.splice(idx, 1);
    target.status = "REMOVED";
    target.isPinned = false;
    state.history.push(target);
    this.db?.saveQueueItem(target);
    return { state, removedItem: target };
  }

  pinSong(
    code: string,
    participantId: string,
    queueItemId: string
  ): { state: InternalRoomState; item: QueueItem; pinned: boolean } | { error: string } {
    const state = this.getRoom(code);
    if (!state) return { error: "Room not found" };
    const participant = state.participants.get(participantId);
    if (!participant || !isModerator(participant)) {
      return { error: "Only the host or co-host can pin songs" };
    }

    const target = state.queue.find((q) => q.id === queueItemId);
    if (!target) return { error: "Song not found in queue" };

    const willPin = !target.isPinned;
    for (const q of state.queue) {
      q.isPinned = false;
    }
    target.isPinned = willPin;
    this.sortRoomQueue(state);
    return { state, item: target, pinned: willPin };
  }

  reorderQueue(
    code: string,
    participantId: string,
    orderedItemIds: string[]
  ): { state: InternalRoomState } | { error: string } {
    const state = this.getRoom(code);
    if (!state) return { error: "Room not found" };
    const participant = state.participants.get(participantId);
    if (!participant || !isModerator(participant)) {
      return { error: "Only the host or co-host can reorder the queue" };
    }

    const byId = new Map(state.queue.map((item) => [item.id, item]));
    const reordered: QueueItem[] = [];
    const seen = new Set<string>();

    for (const id of orderedItemIds) {
      const item = byId.get(id);
      if (item && !seen.has(id)) {
        seen.add(id);
        reordered.push(item);
      }
    }
    for (const item of state.queue) {
      if (!seen.has(item.id)) {
        reordered.push(item);
      }
    }

    state.queue = reordered;
    return { state };
  }

  addChatMessage(
    code: string,
    participantId: string,
    text: string
  ): { state: InternalRoomState; message: ChatMessage } | { error: string } {
    const state = this.getRoom(code);
    if (!state) return { error: "Room not found" };
    const participant = state.participants.get(participantId);
    if (!participant) return { error: "Participant not in room" };

    const cleaned = text.trim().slice(0, 280);
    if (!cleaned) return { error: "Message cannot be empty" };

    const message: ChatMessage = {
      id: crypto.randomUUID(),
      participantId: participant.id,
      nickname: participant.nickname,
      role: participant.role,
      text: cleaned,
      trackTitle: state.playback.nowPlaying?.title,
      createdAt: new Date().toISOString(),
    };

    state.chatMessages.push(message);
    if (state.chatMessages.length > 100) {
      state.chatMessages.splice(0, state.chatMessages.length - 100);
    }

    return { state, message };
  }

  addSystemMessage(code: string, text: string): ChatMessage | null {
    const state = this.getRoom(code);
    if (!state) return null;

    const message: ChatMessage = {
      id: crypto.randomUUID(),
      participantId: "system",
      nickname: "System",
      role: "GUEST",
      text: text.trim().slice(0, 280),
      isSystem: true,
      createdAt: new Date().toISOString(),
    };

    state.chatMessages.push(message);
    if (state.chatMessages.length > 100) {
      state.chatMessages.splice(0, state.chatMessages.length - 100);
    }

    return message;
  }

  advanceToNext(code: string, reason: "PLAYED" | "SKIPPED"): {
    state: InternalRoomState;
    mysteryReveal?: { trackTitle: string; addedByNickname: string; bonusKarma: number };
    needsAutoDj: boolean;
  } | { error: string } {
    const state = this.getRoom(code);
    if (!state) return { error: "Room not found" };

    let mysteryReveal: { trackTitle: string; addedByNickname: string; bonusKarma: number } | undefined;

    if (state.playback.nowPlaying) {
      const finished = state.playback.nowPlaying;
      finished.status = reason;
      if (reason === "PLAYED" && !finished.isAutoDj) {
        const bonusKarma = state.room.settings.mysteryMode ? 10 : 5;
        const submitter = state.participants.get(finished.addedByParticipantId);
        if (submitter) {
          submitter.karmaScore += bonusKarma;
          const subHash = state.participantIdToTokenHash.get(submitter.id);
          if (subHash) this.db?.saveParticipant(submitter, subHash);
        }
        if (state.room.settings.mysteryMode) {
          mysteryReveal = {
            trackTitle: finished.title,
            addedByNickname: finished.addedByNickname,
            bonusKarma,
          };
        }
      }
      this.db?.saveQueueItem(finished);
      state.history.push(finished);
    }

    state.skipVotes.clear();
    let next = state.queue.shift() ?? null;

    // Loop Playlist: when Up Next is empty and loopPlaylist is enabled,
    // re-queue all unique non-removed played songs from history and keep playing seamlessly
    if (!next && state.room.settings.loopPlaylist && state.history.length > 0) {
      const latestStatusByVideo = new Map<string, QueueItem["status"]>();
      for (const h of state.history) {
        latestStatusByVideo.set(h.youtubeVideoId, h.status);
      }
      const seenLoopIds = new Set<string>();
      const loopCandidates: QueueItem[] = [];
      for (const h of state.history) {
        if (h.status !== "PLAYED") continue;
        if (latestStatusByVideo.get(h.youtubeVideoId) === "REMOVED") continue;
        if (seenLoopIds.has(h.youtubeVideoId)) continue;
        seenLoopIds.add(h.youtubeVideoId);
        loopCandidates.push(h);
      }

      if (loopCandidates.length > 0) {
        const baseTime = Date.now();
        const rebuilt: QueueItem[] = loopCandidates.map((src, idx) => ({
          id: crypto.randomUUID(),
          roomId: state.room.id,
          youtubeVideoId: src.youtubeVideoId,
          title: src.title,
          channelName: src.channelName,
          thumbnailUrl: src.thumbnailUrl,
          durationSec: src.durationSec,
          skipSegments: src.skipSegments ?? [],
          addedByParticipantId: src.addedByParticipantId,
          addedByNickname: src.addedByNickname,
          dedication: src.dedication,
          isAutoDj: src.isAutoDj,
          status: "QUEUED",
          netVotes: 0,
          votesByParticipant: {},
          addedAt: new Date(baseTime + idx).toISOString(),
        }));
        next = rebuilt.shift() ?? null;
        for (const qItem of rebuilt) {
          state.queue.push(qItem);
          this.db?.saveQueueItem(qItem);
        }
      }
    }

    if (next) {
      next.status = "PLAYING";
      next.isPinned = false;
      next.playedAt = new Date().toISOString();
      this.db?.saveQueueItem(next);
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

    const minQueue = Math.max(1, Math.min(5, state.room.settings.autoDjMinQueue ?? 1));
    const needsAutoDj =
      state.room.status === "ACTIVE" &&
      state.room.settings.autoDjEnabled &&
      !state.room.settings.loopPlaylist &&
      state.queue.length < minQueue &&
      !state.autoDjInFlight;

    return { state, mysteryReveal, needsAutoDj };
  }

  async fillWithAutoDj(
    code: string,
    options?: { force?: boolean }
  ): Promise<{ added: QueueItem[]; startedPlaying: boolean; state: InternalRoomState } | null> {
    const state = this.getRoom(code);
    const force = Boolean(options?.force);
    if (!state || state.room.status !== "ACTIVE") return null;
    if (!force && !state.room.settings.autoDjEnabled) return null;
    const minQueue = Math.max(1, Math.min(5, state.room.settings.autoDjMinQueue ?? 1));
    if ((!force && state.queue.length >= minQueue) || state.autoDjInFlight) return null;

    const desiredCount = force ? 2 : Math.max(2, minQueue - state.queue.length);

    state.autoDjInFlight = true;
    try {
      const picks = await getAutoDjRecommendations({
        history: state.history,
        queue: state.queue,
        nowPlaying: state.playback.nowPlaying,
        maxSongDurationSec: state.room.settings.maxSongDurationSec,
        language: state.room.settings.autoDjLanguage,
        genre: state.room.settings.autoDjGenre,
        artists: state.room.settings.autoDjArtists,
        count: desiredCount,
      });

      if (picks.length === 0) return null;

      // Fetch SponsorBlock segments in parallel before mutating room state
      const skipSegmentsList = await Promise.all(
        picks.map((p) => fetchSkipSegments(p.videoId))
      );

      // Re-verify room state after async network calls (room may have ended,
      // Auto-DJ may have been disabled, or guests may have filled the queue meanwhile)
      const latestMinQueue = Math.max(1, Math.min(5, state.room.settings.autoDjMinQueue ?? 1));
      if (
        state.room.status !== "ACTIVE" ||
        (!force && !state.room.settings.autoDjEnabled) ||
        (!force && state.queue.length >= latestMinQueue)
      ) {
        return null;
      }

      const added: QueueItem[] = [];
      let startedPlaying = false;
      const baseTime = Date.now();

      for (let i = 0; i < picks.length; i++) {
        const p = picks[i];
        const skipSegments = skipSegmentsList[i];
        const item: QueueItem = {
          id: crypto.randomUUID(),
          roomId: state.room.id,
          youtubeVideoId: p.videoId,
          title: p.title,
          channelName: p.channelName,
          thumbnailUrl: p.thumbnailUrl,
          durationSec: p.durationSec,
          skipSegments,
          addedByParticipantId: state.room.hostParticipantId,
          addedByNickname: "Auto-DJ",
          dedication: p.reason,
          isAutoDj: true,
          status: "QUEUED",
          netVotes: 0,
          votesByParticipant: {},
          addedAt: new Date(baseTime + i).toISOString(),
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

        this.db?.saveQueueItem(item);
        added.push(item);
      }

      this.sortRoomQueue(state);
      return { added, startedPlaying, state };
    } finally {
      state.autoDjInFlight = false;
    }
  }

  requeueHistory(
    code: string,
    participantId: string
  ):
    | { state: InternalRoomState; addedCount: number; skippedCount: number; startedPlaying: boolean }
    | { error: string } {
    const state = this.getRoom(code);
    if (!state) return { error: "Room not found" };
    if (state.room.status === "ENDED") return { error: "Room has ended" };

    const participant = state.participants.get(participantId);
    if (!participant) return { error: "Participant not found in room" };

    const mod = isModerator(participant);
    if (state.room.settings.queueLocked && !mod) {
      return { error: "Queue is currently locked by the host" };
    }

    if (state.history.length === 0) {
      return { error: "No songs in history to re-queue" };
    }

    const activeVideoIds = new Set<string>(state.queue.map((q) => q.youtubeVideoId));
    if (state.playback.nowPlaying) {
      activeVideoIds.add(state.playback.nowPlaying.youtubeVideoId);
    }

    const maxPerUser = state.room.settings.maxSongsPerUser;
    let userQueuedCount = state.queue.filter((q) => q.addedByParticipantId === participantId).length;

    let addedCount = 0;
    let skippedCount = 0;
    let startedPlaying = false;
    const baseTime = Date.now();

    for (const histItem of state.history) {
      if (activeVideoIds.has(histItem.youtubeVideoId)) {
        skippedCount++;
        continue;
      }
      if (!mod && maxPerUser > 0 && userQueuedCount >= maxPerUser) {
        skippedCount++;
        continue;
      }

      activeVideoIds.add(histItem.youtubeVideoId);
      const item: QueueItem = {
        id: crypto.randomUUID(),
        roomId: state.room.id,
        youtubeVideoId: histItem.youtubeVideoId,
        title: histItem.title,
        channelName: histItem.channelName,
        thumbnailUrl: histItem.thumbnailUrl,
        durationSec: histItem.durationSec,
        skipSegments: histItem.skipSegments ?? [],
        addedByParticipantId: participant.id,
        addedByNickname: participant.nickname,
        status: "QUEUED",
        netVotes: 0,
        votesByParticipant: {},
        addedAt: new Date(baseTime + addedCount).toISOString(),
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
        userQueuedCount++;
      }

      this.db?.saveQueueItem(item);
      addedCount++;
    }

    if (addedCount === 0) {
      return { error: "All songs from history are already in the queue or playing" };
    }

    this.sortRoomQueue(state);
    return { state, addedCount, skippedCount, startedPlaying };
  }

  controlPlayback(
    code: string,
    participantId: string,
    action: "play" | "pause" | "skip" | "seek" | "ended",
    offsetSec?: number,
    queueItemId?: string
  ): {
    state: InternalRoomState;
    /** True when the action referred to a track that is no longer playing and was ignored */
    stale?: boolean;
    mysteryReveal?: { trackTitle: string; addedByNickname: string; bonusKarma: number };
    needsAutoDj?: boolean;
  } | { error: string } {
    const state = this.getRoom(code);
    if (!state) return { error: "Room not found" };
    const participant = state.participants.get(participantId);
    if (!participant || !isModerator(participant)) {
      return { error: "Only the host or co-host can control playback" };
    }

    if (queueItemId && queueItemId !== state.playback.nowPlaying?.id) {
      return { state, stale: true };
    }

    if (action === "skip") return this.advanceToNext(code, "SKIPPED");
    if (action === "ended") return this.advanceToNext(code, "PLAYED");

    const nowMs = Date.now();
    const requestedPos =
      typeof offsetSec === "number" && Number.isFinite(offsetSec)
        ? clampToTrack(state.playback, offsetSec)
        : undefined;
    const position = requestedPos ?? currentPositionSec(state.playback, nowMs);

    if (action === "pause") {
      state.playback.isPlaying = false;
      state.playback.offsetSec = position;
      state.playback.startedAtServerMs = nowMs;
    } else if (action === "play") {
      // Resuming a track that already ran out: move on instead of playing past its end
      if (requestedPos === undefined && hasReachedEnd(state.playback, nowMs)) {
        return this.advanceToNext(code, "PLAYED");
      }
      state.playback.isPlaying = true;
      state.playback.offsetSec = position;
      state.playback.startedAtServerMs = nowMs;
    } else if (action === "seek" && requestedPos !== undefined) {
      state.playback.offsetSec = requestedPos;
      state.playback.startedAtServerMs = nowMs;
    }

    return { state };
  }

  castSkipVote(
    code: string,
    participantId: string,
    choice: "skip" | "keep"
  ): {
    state: InternalRoomState;
    skipped: boolean;
    activeChoice: "skip" | "keep" | null;
    needsAutoDj?: boolean;
  } | { error: string } {
    const state = this.getRoom(code);
    if (!state) return { error: "Room not found" };
    if (!state.playback.nowPlaying) return { error: "Nothing is currently playing" };
    if (!state.participants.has(participantId)) return { error: "Participant not in room" };

    const prev = state.skipVotes.get(participantId);
    let activeChoice: "skip" | "keep" | null = choice;
    if (prev === choice) {
      state.skipVotes.delete(participantId);
      activeChoice = null;
    } else {
      state.skipVotes.set(participantId, choice);
    }

    const skipState = this.getSkipState(state);

    if (skipState.skipCount - skipState.keepCount >= skipState.requiredNetSkips) {
      const adv = this.advanceToNext(code, "SKIPPED");
      const needsAutoDj = "error" in adv ? false : adv.needsAutoDj;
      return { state, skipped: true, activeChoice: null, needsAutoDj };
    }

    return { state, skipped: false, activeChoice };
  }

  setParticipantRole(
    code: string,
    actorId: string,
    targetId: string,
    action: "promote_cohost" | "demote_guest" | "transfer_host"
  ): { state: InternalRoomState } | { error: string } {
    const state = this.getRoom(code);
    if (!state) return { error: "Room not found" };

    const actor = state.participants.get(actorId);
    if (!actor || actor.role !== "ADMIN") {
      return { error: "Only the room host can manage roles" };
    }

    const target = state.participants.get(targetId);
    if (!target) return { error: "Participant not found" };
    if (target.id === actor.id) return { error: "Cannot change your own role" };
    if (action === "demote_guest" && this.isOwner(state, target.id)) {
      return { error: "The room owner cannot be demoted" };
    }

    if (action === "promote_cohost") {
      target.role = "CO_HOST";
      const targetHash = state.participantIdToTokenHash.get(target.id);
      if (targetHash) this.db?.saveParticipant(target, targetHash);
    } else if (action === "demote_guest") {
      target.role = "GUEST";
      const targetHash = state.participantIdToTokenHash.get(target.id);
      if (targetHash) this.db?.saveParticipant(target, targetHash);
    } else if (action === "transfer_host") {
      if (!target.isConnected) {
        return { error: "Cannot transfer Host to an offline participant" };
      }
      if (target.nickname === "TV Display") {
        return { error: "Cannot transfer Host to TV Display" };
      }
      // Guarantee at most one ADMIN in the room
      for (const p of state.participants.values()) {
        if (p.id !== target.id && p.role === "ADMIN") {
          p.role = "CO_HOST";
          const pHash = state.participantIdToTokenHash.get(p.id);
          if (pHash) this.db?.saveParticipant(p, pHash);
        }
      }
      actor.role = "CO_HOST";
      target.role = "ADMIN";
      state.room.hostParticipantId = target.id;
      // Intentional manual transfer clears any pending original-host reclaim
      state.originalHostId = undefined;
      state.originalHostReclaimUntilMs = undefined;
      const actorHash = state.participantIdToTokenHash.get(actor.id);
      const targetHash = state.participantIdToTokenHash.get(target.id);
      if (actorHash) this.db?.saveParticipant(actor, actorHash);
      if (targetHash) this.db?.saveParticipant(target, targetHash);
      this.db?.saveRoom(state.room, state.passcodeHash, state.staffPinHash);
    }

    return { state };
  }

  kickParticipant(
    code: string,
    actorId: string,
    targetId: string
  ): { state: InternalRoomState; kickedParticipant: Participant } | { error: string } {
    const state = this.getRoom(code);
    if (!state) return { error: "Room not found" };

    const actor = state.participants.get(actorId);
    if (!actor || actor.role !== "ADMIN") {
      return { error: "Only the room host can kick participants" };
    }

    const target = state.participants.get(targetId);
    if (!target) return { error: "Participant not found" };
    if (target.id === actor.id) return { error: "You cannot kick yourself" };
    if (this.isOwner(state, target.id)) return { error: "The room owner cannot be kicked" };

    target.isConnected = false;
    target.role = "GUEST";
    state.skipVotes.delete(target.id);

    const tokenHash = state.participantIdToTokenHash.get(target.id);
    if (tokenHash) {
      state.bannedTokenHashes.add(tokenHash);
      this.db?.saveParticipant(target, tokenHash);
    }

    return { state, kickedParticipant: target };
  }

  autoTransferHost(code: string): { state: InternalRoomState; newHost: Participant } | null {
    const state = this.getRoom(code);
    if (!state || state.room.status !== "ACTIVE") return null;

    const currentHost = state.participants.get(state.room.hostParticipantId);
    if (currentHost?.isConnected) return null;

    const connectedOthers = [...state.participants.values()]
      .filter((p) => p.isConnected && p.id !== state.room.hostParticipantId)
      .sort((a, b) => new Date(a.joinedAt).getTime() - new Date(b.joinedAt).getTime());

    if (connectedOthers.length === 0) return null;

    const pool = connectedOthers.filter((p) => p.nickname !== "TV Display");
    if (pool.length === 0) return null;

    // Venue Lock: with a Staff PIN or an owner, only auto-transfer to a connected CO_HOST (never a random GUEST)
    const candidate = this.isHostLocked(state)
      ? pool.find((p) => p.role === "CO_HOST")
      : (pool.find((p) => p.role === "CO_HOST") ?? pool[0]);
    if (!candidate) return null;

    for (const p of state.participants.values()) {
      if (p.id !== candidate.id && p.role === "ADMIN") {
        p.role = "CO_HOST";
        const oldHash = state.participantIdToTokenHash.get(p.id);
        if (oldHash) this.db?.saveParticipant(p, oldHash);
      }
    }

    candidate.role = "ADMIN";
    state.room.hostParticipantId = candidate.id;

    const newHash = state.participantIdToTokenHash.get(candidate.id);
    if (newHash) this.db?.saveParticipant(candidate, newHash);
    this.db?.saveRoom(state.room, state.passcodeHash, state.staffPinHash);

    return { state, newHost: candidate };
  }

  updateSettings(
    code: string,
    participantId: string,
    updates: { playbackMode?: PlaybackMode; votingMode?: VotingMode; settings?: Partial<RoomSettings> }
  ): { state: InternalRoomState } | { error: string } {
    const state = this.getRoom(code);
    if (!state) return { error: "Room not found" };
    const participant = state.participants.get(participantId);
    if (!participant || !isModerator(participant)) {
      return { error: "Only the host or co-host can update settings" };
    }

    if (updates.playbackMode) state.room.playbackMode = updates.playbackMode;
    if (updates.votingMode) state.room.votingMode = updates.votingMode;
    if (updates.settings) {
      const sanitized: Partial<RoomSettings> = { ...updates.settings };
      if (sanitized.venueName !== undefined) {
        sanitized.venueName = sanitized.venueName.trim().slice(0, 60);
      }
      if (sanitized.autoDjLanguage !== undefined) {
        sanitized.autoDjLanguage = sanitized.autoDjLanguage.trim().slice(0, 120);
      }
      if (sanitized.autoDjGenre !== undefined) {
        sanitized.autoDjGenre = sanitized.autoDjGenre.trim().slice(0, 120);
      }
      if (sanitized.autoDjArtists !== undefined) {
        sanitized.autoDjArtists = sanitized.autoDjArtists.trim().slice(0, 160);
      }
      if (sanitized.autoDjMinQueue !== undefined) {
        const n = Math.round(Number(sanitized.autoDjMinQueue));
        sanitized.autoDjMinQueue = Number.isFinite(n) ? Math.max(1, Math.min(5, n)) : 1;
      }
      if (sanitized.venueTagline !== undefined) {
        sanitized.venueTagline = sanitized.venueTagline.trim().slice(0, 90);
      }
      if (sanitized.venueLogoUrl !== undefined) {
        const logo = sanitized.venueLogoUrl.trim();
        const isSafeLogo =
          logo === "" ||
          ((logo.startsWith("https://") ||
            logo.startsWith("http://") ||
            logo.startsWith("data:image/")) &&
            logo.length <= 70_000);
        if (!isSafeLogo) {
          return { error: "Venue logo must be an image upload (under 50KB) or an http(s) URL" };
        }
        sanitized.venueLogoUrl = logo;
      }
      if (sanitized.venueCustomHex !== undefined) {
        const hex = sanitized.venueCustomHex.trim();
        sanitized.venueCustomHex = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : "";
      }
      if (sanitized.venueTheme !== undefined) {
        const validThemes = new Set(["midnight", "warm_cafe", "daylight", "neon_club"]);
        if (!validThemes.has(sanitized.venueTheme)) {
          sanitized.venueTheme = "midnight";
        }
      }
      if (sanitized.venueMenuUrl !== undefined) {
        const url = sanitized.venueMenuUrl.trim().slice(0, 300);
        sanitized.venueMenuUrl =
          url === "" || url.startsWith("https://") || url.startsWith("http://") ? url : "";
      }
      if (sanitized.venueReviewUrl !== undefined) {
        const url = sanitized.venueReviewUrl.trim().slice(0, 300);
        sanitized.venueReviewUrl =
          url === "" || url.startsWith("https://") || url.startsWith("http://") ? url : "";
      }
      if (sanitized.venueSocialHandle !== undefined) {
        sanitized.venueSocialHandle = sanitized.venueSocialHandle.trim().slice(0, 50);
      }
      if (sanitized.venueBannerText !== undefined) {
        sanitized.venueBannerText = sanitized.venueBannerText.trim().slice(0, 240);
      }
      if (sanitized.venueBannerStyle !== undefined) {
        const validStyles = new Set(["marquee", "shimmer", "pulse", "neon_ticker"]);
        if (!validStyles.has(sanitized.venueBannerStyle)) {
          sanitized.venueBannerStyle = "marquee";
        }
      }
      if (sanitized.venuePromoSlides !== undefined) {
        sanitized.venuePromoSlides = sanitized.venuePromoSlides
          .slice(0, 5)
          .map((slide) => {
            const img = (slide.imageUrl ?? "").trim();
            const safeImg =
              img === "" ||
              ((img.startsWith("https://") ||
                img.startsWith("http://") ||
                img.startsWith("data:image/")) &&
                img.length <= 90_000)
                ? img
                : "";
            return {
              id: (slide.id || crypto.randomUUID()).slice(0, 48),
              title: (slide.title ?? "").trim().slice(0, 80),
              subtitle: (slide.subtitle ?? "").trim().slice(0, 120) || undefined,
              badge: (slide.badge ?? "").trim().slice(0, 24) || undefined,
              imageUrl: safeImg || undefined,
            };
          })
          .filter((slide) => slide.title.length > 0);
      }
      if (sanitized.fairRotation !== undefined) {
        sanitized.fairRotation = Boolean(sanitized.fairRotation);
      }
      const rotationChanged =
        sanitized.fairRotation !== undefined &&
        sanitized.fairRotation !== Boolean(state.room.settings.fairRotation);
      state.room.settings = { ...state.room.settings, ...sanitized };
      if (rotationChanged) this.sortRoomQueue(state);
    }
    this.db?.saveRoom(state.room, state.passcodeHash, state.staffPinHash);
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
          const tokenHash = state.participantIdToTokenHash.get(p.id);
          if (tokenHash) this.db?.saveParticipant(p, tokenHash);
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
    if (state.ownerAccountId && !this.isOwner(state, participantId)) {
      return { error: "Only the room owner can end this room" };
    }

    if (state.playback.nowPlaying) {
      state.playback.nowPlaying.status = "PLAYED";
      this.db?.saveQueueItem(state.playback.nowPlaying);
      state.history.push(state.playback.nowPlaying);
      state.playback.nowPlaying = null;
      state.playback.isPlaying = false;
    }

    state.room.status = "ENDED";
    state.room.endedAt = new Date().toISOString();
    this.db?.saveRoom(state.room, state.passcodeHash, state.staffPinHash);

    const played = state.history.filter((t) => t.status === "PLAYED" || t.status === "SKIPPED");
    const wrapped = this.buildWrapped(state.room, [...state.participants.values()], played);

    return { wrapped, state };
  }

  async getWrappedSummary(code: string): Promise<{
    wrapped: WrappedSummary;
    status: RoomStatus;
    createdAt: string;
    endedAt?: string;
    queuedCount: number;
  } | null> {
    const upper = code.toUpperCase();
    const inMemory = this.rooms.get(upper);
    if (inMemory) {
      const played = [
        ...inMemory.history.filter((t) => t.status === "PLAYED" || t.status === "SKIPPED"),
        ...(inMemory.playback.nowPlaying ? [inMemory.playback.nowPlaying] : []),
      ];
      return {
        wrapped: this.buildWrapped(inMemory.room, [...inMemory.participants.values()], played),
        status: inMemory.room.status,
        createdAt: inMemory.room.createdAt,
        endedAt: inMemory.room.endedAt,
        queuedCount: inMemory.queue.length,
      };
    }

    const fromDb = await this.db?.loadRoomByCode(upper);
    if (!fromDb) return null;

    const played = fromDb.items.filter(
      (i) => i.status === "PLAYED" || i.status === "SKIPPED" || i.status === "PLAYING"
    );
    const queuedCount = fromDb.items.filter((i) => i.status === "QUEUED").length;

    return {
      wrapped: this.buildWrapped(
        fromDb.room,
        fromDb.participants.map((p) => p.participant),
        played
      ),
      status: fromDb.room.status,
      createdAt: fromDb.room.createdAt,
      endedAt: fromDb.room.endedAt,
      queuedCount,
    };
  }

  private buildWrapped(
    room: Room,
    participants: Participant[],
    played: QueueItem[]
  ): WrappedSummary {
    const crowdFavorite = [...played].sort((a, b) => b.netVotes - a.netVotes)[0] ?? null;
    const topDj = [...participants].sort((a, b) => b.karmaScore - a.karmaScore)[0] ?? null;

    return {
      roomCode: room.code,
      roomName: room.name,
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
  }

  getLiveStats(): {
    activeRooms: number;
    onlineListeners: number;
    memorySongsPlayed: number;
    totalRoomsInMemory: number;
  } {
    let activeRooms = 0;
    let onlineListeners = 0;
    let memorySongsPlayed = 0;
    const now = Date.now();
    for (const state of this.rooms.values()) {
      if (state.room.status === "ACTIVE") {
        const roomOnline = [...state.participants.values()].filter((p) => p.isConnected).length;
        const isFresh = now - new Date(state.room.createdAt).getTime() < NEW_ROOM_VISIBILITY_GRACE_MS;
        if (roomOnline > 0 || isFresh || state.room.settings.keepActive) {
          activeRooms++;
          onlineListeners += roomOnline;
        }
      }
      const playedInHistory = state.history.filter(
        (t) => t.status === "PLAYED" || t.status === "SKIPPED"
      ).length;
      memorySongsPlayed += playedInHistory + (state.playback.nowPlaying ? 1 : 0);
    }
    return {
      activeRooms,
      onlineListeners,
      memorySongsPlayed,
      totalRoomsInMemory: this.rooms.size,
    };
  }

  listActiveRooms(): Array<{
    code: string;
    name: string;
    hasPasscode: boolean;
    keepActive: boolean;
    playbackMode: PlaybackMode;
    votingMode: VotingMode;
    onlineCount: number;
    queueLength: number;
    nowPlayingTitle: string | null;
    createdAt: string;
  }> {
    const active: Array<{
      code: string;
      name: string;
      hasPasscode: boolean;
      keepActive: boolean;
      playbackMode: PlaybackMode;
      votingMode: VotingMode;
      onlineCount: number;
      queueLength: number;
      nowPlayingTitle: string | null;
      createdAt: string;
    }> = [];

    const now = Date.now();
    for (const state of this.rooms.values()) {
      if (state.room.status !== "ACTIVE") continue;
      if (state.room.settings.unlisted) continue;
      const onlineCount = [...state.participants.values()].filter((p) => p.isConnected).length;
      const isFresh = now - new Date(state.room.createdAt).getTime() < NEW_ROOM_VISIBILITY_GRACE_MS;
      if (onlineCount === 0 && !isFresh && !state.room.settings.keepActive) continue;
      active.push({
        code: state.room.code,
        name: state.room.name,
        hasPasscode: state.room.hasPasscode,
        keepActive: state.room.settings.keepActive,
        playbackMode: state.room.playbackMode,
        votingMode: state.room.votingMode,
        onlineCount,
        queueLength: state.queue.length,
        nowPlayingTitle: state.playback.nowPlaying?.title ?? null,
        createdAt: state.room.createdAt,
      });
    }

    return active.sort((a, b) => b.onlineCount - a.onlineCount || b.createdAt.localeCompare(a.createdAt));
  }

  getSongHighlightsInMemory(limit = 12): {
    recent: Array<{
      youtubeVideoId: string;
      title: string;
      channelName: string;
      thumbnailUrl: string;
      netVotes: number;
      addedByNickname: string;
      roomCode: string;
      roomName: string;
      playedAt: string;
    }>;
    favorites: Array<{
      youtubeVideoId: string;
      title: string;
      channelName: string;
      thumbnailUrl: string;
      totalVotes: number;
      playCount: number;
    }>;
  } {
    const allPlayed: Array<{ item: QueueItem; roomCode: string; roomName: string }> = [];
    for (const state of this.rooms.values()) {
      for (const item of state.history) {
        if (item.status === "PLAYED" || item.status === "SKIPPED") {
          allPlayed.push({ item, roomCode: state.room.code, roomName: state.room.name });
        }
      }
      if (state.playback.nowPlaying) {
        allPlayed.push({
          item: state.playback.nowPlaying,
          roomCode: state.room.code,
          roomName: state.room.name,
        });
      }
    }

    const recent = [...allPlayed]
      .sort((a, b) => {
        const ta = new Date(a.item.playedAt ?? a.item.addedAt).getTime();
        const tb = new Date(b.item.playedAt ?? b.item.addedAt).getTime();
        return tb - ta;
      })
      .slice(0, limit)
      .map(({ item, roomCode, roomName }) => ({
        youtubeVideoId: item.youtubeVideoId,
        title: item.title,
        channelName: item.channelName,
        thumbnailUrl: item.thumbnailUrl,
        netVotes: item.netVotes,
        addedByNickname: item.addedByNickname,
        roomCode,
        roomName,
        playedAt: item.playedAt ?? item.addedAt,
      }));

    const byVideo = new Map<
      string,
      {
        youtubeVideoId: string;
        title: string;
        channelName: string;
        thumbnailUrl: string;
        totalVotes: number;
        playCount: number;
      }
    >();

    for (const { item } of allPlayed) {
      const existing = byVideo.get(item.youtubeVideoId);
      if (existing) {
        existing.totalVotes += item.netVotes;
        existing.playCount += 1;
      } else {
        byVideo.set(item.youtubeVideoId, {
          youtubeVideoId: item.youtubeVideoId,
          title: item.title,
          channelName: item.channelName,
          thumbnailUrl: item.thumbnailUrl,
          totalVotes: item.netVotes,
          playCount: 1,
        });
      }
    }

    const favorites = [...byVideo.values()]
      .sort((a, b) => b.totalVotes - a.totalVotes || b.playCount - a.playCount)
      .slice(0, limit);

    return { recent, favorites };
  }

  getSkipState(state: InternalRoomState): SkipVoteState {
    let skipCount = 0;
    let keepCount = 0;
    for (const [participantId, v] of state.skipVotes.entries()) {
      const p = state.participants.get(participantId);
      if (!p || !p.isConnected) continue;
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

  private maskItemForClient(item: QueueItem, mysteryMode: boolean): QueueItem {
    if (!mysteryMode || item.isAutoDj) return item;
    return { ...item, addedByNickname: "Mystery DJ" };
  }

  getClientQueue(state: InternalRoomState): QueueItem[] {
    return state.queue.map((q) => this.maskItemForClient(q, state.room.settings.mysteryMode));
  }

  getClientHistory(state: InternalRoomState): QueueItem[] {
    return [...state.history].reverse();
  }

  getClientPlayback(state: InternalRoomState): PlaybackState {
    if (!state.playback.nowPlaying || !state.room.settings.mysteryMode) {
      return state.playback;
    }
    return {
      ...state.playback,
      nowPlaying: this.maskItemForClient(state.playback.nowPlaying, true),
    };
  }

  getClientPendingQueue(state: InternalRoomState): QueueItem[] {
    return [...state.pendingQueue];
  }

  getSnapshot(state: InternalRoomState, self: Participant): RoomSnapshot {
    return {
      room: state.room,
      self,
      participants: [...state.participants.values()],
      playback: this.getClientPlayback(state),
      queue: this.getClientQueue(state),
      pendingQueue: this.getClientPendingQueue(state),
      history: this.getClientHistory(state),
      chatMessages: state.chatMessages,
      skipState: this.getSkipState(state),
      serverNowMs: Date.now(),
      ...this.ownershipOf(state, self),
    };
  }
}
