export type PlaybackMode = "HOST_ONLY" | "SYNCED";
export type VotingMode = "CLASSIC" | "TOKENS";
export type RoomStatus = "ACTIVE" | "ENDED";
export type ParticipantRole = "ADMIN" | "CO_HOST" | "GUEST";
export type QueueItemStatus = "QUEUED" | "PLAYING" | "PLAYED" | "SKIPPED" | "REMOVED";

export interface RoomSettings {
  maxSongDurationSec: number;
  maxSongsPerUser: number;
  skipThresholdRatio: number; // e.g. 0.4 => 40% net skip votes
  queueLocked: boolean;
  sponsorBlockEnabled: boolean;
  autoDjEnabled: boolean;
  mysteryMode: boolean;
  keepActive: boolean;
  keepPlayingWhenEmpty: boolean;
  smoothFadeEnabled: boolean;
  unlisted?: boolean;
  loopPlaylist?: boolean;
}

export interface Room {
  id: string;
  code: string;
  name: string;
  hostParticipantId: string;
  playbackMode: PlaybackMode;
  votingMode: VotingMode;
  settings: RoomSettings;
  hasPasscode: boolean;
  status: RoomStatus;
  createdAt: string;
  endedAt?: string;
}

export interface Participant {
  id: string;
  roomId: string;
  nickname: string;
  role: ParticipantRole;
  tokensRemaining: number;
  karmaScore: number;
  isConnected: boolean;
  joinedAt: string;
}

export interface SkipSegment {
  start: number;
  end: number;
  category: string;
}

export interface QueueItem {
  id: string;
  roomId: string;
  youtubeVideoId: string;
  title: string;
  channelName: string;
  thumbnailUrl: string;
  durationSec: number;
  skipSegments: SkipSegment[];
  addedByParticipantId: string;
  addedByNickname: string;
  dedication?: string;
  isAutoDj?: boolean;
  isPinned?: boolean;
  status: QueueItemStatus;
  netVotes: number;
  /** Map of participantId -> vote weight (+1, -1, or +N tokens) */
  votesByParticipant: Record<string, number>;
  addedAt: string;
  playedAt?: string;
}

export interface PlaybackState {
  nowPlaying: QueueItem | null;
  isPlaying: boolean;
  /** Server Unix timestamp (ms) when playback last started/resumed */
  startedAtServerMs: number;
  /** Offset in seconds at startedAtServerMs */
  offsetSec: number;
}

export interface SkipVoteState {
  skipCount: number;
  keepCount: number;
  requiredNetSkips: number;
}

export interface ChatMessage {
  id: string;
  participantId: string;
  nickname: string;
  role: ParticipantRole;
  text: string;
  trackTitle?: string;
  isSystem?: boolean;
  createdAt: string;
}

export interface RoomSnapshot {
  room: Room;
  self: Participant;
  participants: Participant[];
  playback: PlaybackState;
  queue: QueueItem[];
  history: QueueItem[];
  chatMessages: ChatMessage[];
  skipState: SkipVoteState;
  serverNowMs: number;
}

export interface YouTubeSearchResult {
  videoId: string;
  title: string;
  channelName: string;
  thumbnailUrl: string;
  durationSec: number;
}

export interface SyncedLyricLine {
  timeSec: number;
  text: string;
}

export interface LyricsResult {
  found: boolean;
  trackName?: string;
  artistName?: string;
  syncedLines?: SyncedLyricLine[];
  plainLyrics?: string;
}

export interface WrappedSummary {
  roomCode: string;
  roomName: string;
  totalSongsPlayed: number;
  totalDurationSec: number;
  topDj: { nickname: string; karmaScore: number } | null;
  crowdFavorite: { title: string; youtubeVideoId: string; netVotes: number } | null;
  playedTracks: Array<{ title: string; youtubeVideoId: string; addedBy: string }>;
}
