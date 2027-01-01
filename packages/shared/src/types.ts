export type PlaybackMode = "HOST_ONLY" | "SYNCED";
export type VotingMode = "CLASSIC" | "TOKENS";
export type RoomStatus = "ACTIVE" | "ENDED";
export type ParticipantRole = "ADMIN" | "CO_HOST" | "GUEST";
export type QueueItemStatus = "PENDING" | "QUEUED" | "PLAYING" | "PLAYED" | "SKIPPED" | "REMOVED";
export type VenueAccentColor = "violet" | "emerald" | "amber" | "rose" | "sky";
export type VenueThemePreset = "midnight" | "warm_cafe" | "daylight" | "neon_club";
export type VenueBannerStyle = "marquee" | "shimmer" | "pulse" | "neon_ticker";

export interface VenuePromoSlide {
  id: string;
  title: string;
  subtitle?: string;
  badge?: string;
  imageUrl?: string;
}

export interface RoomSettings {
  maxSongDurationSec: number;
  maxSongsPerUser: number;
  skipThresholdRatio: number; // e.g. 0.4 => 40% net skip votes
  queueLocked: boolean;
  sponsorBlockEnabled: boolean;
  autoDjEnabled: boolean;
  autoDjLanguage?: string;
  autoDjGenre?: string;
  autoDjArtists?: string;
  autoDjMinQueue?: number;
  mysteryMode: boolean;
  keepActive: boolean;
  keepPlayingWhenEmpty: boolean;
  smoothFadeEnabled: boolean;
  unlisted?: boolean;
  loopPlaylist?: boolean;
  approvalRequired?: boolean;
  /** Guests take turns instead of the queue being ordered purely by votes */
  fairRotation?: boolean;
  venueName?: string;
  venueLogoUrl?: string;
  venueTagline?: string;
  venueWifiName?: string;
  venueWifiPassword?: string;
  venuePromoText?: string;
  venueAccentColor?: VenueAccentColor;
  venueTheme?: VenueThemePreset;
  venueCustomHex?: string;
  venueMenuUrl?: string;
  venueSocialHandle?: string;
  venueReviewUrl?: string;
  venuePromoSlides?: VenuePromoSlide[];
  venueInterstitialEnabled?: boolean;
  venueBannerText?: string;
  venueBannerStyle?: VenueBannerStyle;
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
  hasStaffPin?: boolean;
  /** True when the room is linked to a signed-in account */
  hasOwner?: boolean;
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
  pendingQueue?: QueueItem[];
  history: QueueItem[];
  chatMessages: ChatMessage[];
  skipState: SkipVoteState;
  serverNowMs: number;
  /** This user is signed in to the account that owns the room */
  isOwner?: boolean;
  /** This user created the room and nobody has linked it to an account yet */
  canClaimOwnership?: boolean;
}

export interface AccountInfo {
  id: string;
  email: string;
  displayName: string;
}

export interface OwnedRoomSummary {
  code: string;
  name: string;
  status: RoomStatus;
  isPersonal: boolean;
  createdAt: string;
}

export interface FavoriteSong {
  youtubeVideoId: string;
  title: string;
  channelName: string;
  durationSec: number;
  addedAt: string;
}

export const MAX_FAVORITES = 500;

export interface SongAnalytics {
  youtubeVideoId: string;
  title: string;
  channelName: string;
  /** Times the song started, including plays that were skipped */
  plays: number;
  skips: number;
  netVotes: number;
}

export interface VenueAnalytics {
  rangeDays: number;
  plays: number;
  skips: number;
  visits: number;
  uniqueSongs: number;
  /** Hour (0-23) with the most guest arrivals, or null without data */
  peakHour: number | null;
  hourly: Array<{ hour: number; visits: number; plays: number }>;
  topSongs: SongAnalytics[];
  mostSkipped: SongAnalytics[];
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
