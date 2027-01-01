import type {
  ChatMessage,
  Participant,
  PlaybackMode,
  PlaybackState,
  QueueItem,
  RoomSettings,
  RoomSnapshot,
  SkipVoteState,
  VenueAnalytics,
  VotingMode,
  WrappedSummary,
} from "./types.js";

export interface JoinRoomPayload {
  roomCode: string;
  nickname: string;
  guestToken?: string;
  passcode?: string;
  /** Session token of a signed-in account */
  accountToken?: string;
}

export interface AddSongPayload {
  roomCode: string;
  urlOrId: string;
  title?: string;
  channelName?: string;
  durationSec?: number;
  dedication?: string;
}

export interface ImportPlaylistPayload {
  roomCode: string;
  playlistUrlOrId: string;
}

export interface VoteSongPayload {
  roomCode: string;
  queueItemId: string;
  /** +1 for upvote, -1 for downvote, 0 to remove vote (Classic mode) */
  delta: number;
}

export interface PlaybackControlPayload {
  roomCode: string;
  action: "play" | "pause" | "skip" | "seek" | "ended";
  offsetSec?: number;
  /** Track the sender was acting on; the server ignores the action if that track is no longer playing */
  queueItemId?: string;
}

export interface SkipVotePayload {
  roomCode: string;
  choice: "skip" | "keep";
}

export interface UpdateSettingsPayload {
  roomCode: string;
  playbackMode?: PlaybackMode;
  votingMode?: VotingMode;
  settings?: Partial<RoomSettings>;
}

export interface RemoveSongPayload {
  roomCode: string;
  queueItemId: string;
}

export interface PinSongPayload {
  roomCode: string;
  queueItemId: string;
}

export interface ReorderQueuePayload {
  roomCode: string;
  orderedItemIds: string[];
}

export interface ChatSendPayload {
  roomCode: string;
  text: string;
}

export interface KickParticipantPayload {
  roomCode: string;
  targetParticipantId: string;
}

export interface ReactionPayload {
  roomCode: string;
  emoji: string;
}

export interface SetParticipantRolePayload {
  roomCode: string;
  targetParticipantId: string;
  action: "promote_cohost" | "demote_guest" | "transfer_host";
}

export interface OwnershipState {
  isOwner: boolean;
  canClaimOwnership: boolean;
}

export interface ActionAck<T = undefined> {
  ok: boolean;
  error?: string;
  data?: T;
}

export interface ClientToServerEvents {
  "room:join": (
    payload: JoinRoomPayload,
    ack: (res: ActionAck<{ snapshot: RoomSnapshot; guestToken: string }>) => void
  ) => void;
  "queue:add": (
    payload: AddSongPayload,
    ack: (res: ActionAck<{ item: QueueItem; pendingApproval?: boolean }>) => void
  ) => void;
  "queue:import_playlist": (
    payload: ImportPlaylistPayload,
    ack: (res: ActionAck<{ addedCount: number; skippedCount: number }>) => void
  ) => void;
  "queue:vote": (payload: VoteSongPayload, ack: (res: ActionAck) => void) => void;
  "queue:remove": (payload: RemoveSongPayload, ack: (res: ActionAck) => void) => void;
  "queue:pin": (payload: PinSongPayload, ack: (res: ActionAck) => void) => void;
  "queue:reorder": (payload: ReorderQueuePayload, ack: (res: ActionAck) => void) => void;
  "queue:trigger_autodj": (
    payload: { roomCode: string },
    ack: (res: ActionAck<{ addedCount: number }>) => void
  ) => void;
  "queue:requeue_history": (
    payload: { roomCode: string },
    ack: (res: ActionAck<{ addedCount: number; skippedCount: number }>) => void
  ) => void;
  "queue:approve": (
    payload: { roomCode: string; queueItemId: string },
    ack: (res: ActionAck) => void
  ) => void;
  "queue:reject": (
    payload: { roomCode: string; queueItemId: string },
    ack: (res: ActionAck) => void
  ) => void;
  "room:set_staff_pin": (
    payload: { roomCode: string; staffPin: string },
    ack: (res: ActionAck<{ hasStaffPin: boolean }>) => void
  ) => void;
  "room:staff_auth": (
    payload: { roomCode: string; staffPin: string; desiredRole: "ADMIN" | "CO_HOST" },
    ack: (res: ActionAck<{ role: "ADMIN" | "CO_HOST" }>) => void
  ) => void;
  /** Links (or, with null, unlinks) the signed-in account to this participant */
  "room:attach_account": (
    payload: { roomCode: string; accountToken: string | null },
    ack: (res: ActionAck<OwnershipState>) => void
  ) => void;
  "room:claim_ownership": (
    payload: { roomCode: string },
    ack: (res: ActionAck<OwnershipState>) => void
  ) => void;
  "room:take_host": (payload: { roomCode: string }, ack: (res: ActionAck) => void) => void;
  "room:analytics": (
    payload: { roomCode: string; rangeDays: number; timeZone: string },
    ack: (res: ActionAck<VenueAnalytics>) => void
  ) => void;
  "chat:send": (payload: ChatSendPayload, ack: (res: ActionAck) => void) => void;
  "playback:control": (payload: PlaybackControlPayload, ack: (res: ActionAck) => void) => void;
  "playback:skip_vote": (payload: SkipVotePayload, ack: (res: ActionAck) => void) => void;
  "room:update_settings": (payload: UpdateSettingsPayload, ack: (res: ActionAck) => void) => void;
  "participant:set_role": (payload: SetParticipantRolePayload, ack: (res: ActionAck) => void) => void;
  "participant:kick": (payload: KickParticipantPayload, ack: (res: ActionAck) => void) => void;
  "room:end": (payload: { roomCode: string }, ack: (res: ActionAck<{ wrapped: WrappedSummary }>) => void) => void;
  "reaction:send": (payload: ReactionPayload) => void;
}

export interface ServerToClientEvents {
  "room:participants": (payload: { participants: Participant[] }) => void;
  "room:host_status": (payload: {
    hostConnected: boolean;
    graceEndsAtMs?: number;
    transferredToNickname?: string;
  }) => void;
  "room:settings_updated": (payload: {
    playbackMode: PlaybackMode;
    votingMode: VotingMode;
    settings: RoomSettings;
    hasStaffPin?: boolean;
  }) => void;
  "queue:updated": (payload: {
    queue: QueueItem[];
    pendingQueue?: QueueItem[];
    history?: QueueItem[];
  }) => void;
  "playback:updated": (payload: { playback: PlaybackState; serverNowMs: number }) => void;
  "skip:updated": (payload: { skipState: SkipVoteState }) => void;
  "reaction:received": (payload: { emoji: string; nickname: string; id: string }) => void;
  "chat:message": (payload: { message: ChatMessage }) => void;
  "room:mystery_reveal": (payload: { trackTitle: string; addedByNickname: string; bonusKarma: number }) => void;
  "room:kicked": (payload: { reason: string }) => void;
  "room:ended": (payload: { wrapped: WrappedSummary }) => void;
}
