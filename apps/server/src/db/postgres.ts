import { Pool } from "pg";
import type {
  OwnedRoomSummary,
  Participant,
  ParticipantRole,
  PlaybackMode,
  QueueItem,
  QueueItemStatus,
  Room,
  RoomSettings,
  RoomStatus,
  SkipSegment,
  VotingMode,
} from "@vibequeue/shared";

export interface HydratedRoomData {
  room: Room;
  passcodeHash?: string;
  staffPinHash?: string;
  ownerAccountId?: string;
  /** Return visits; a first visit is the participant's joinedAt */
  visits: Array<{ participantId: string; atMs: number }>;
  participants: Array<{ participant: Participant; guestTokenHash: string }>;
  items: QueueItem[];
}

function isLocalDatabaseUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
  } catch {
    return false;
  }
}

export class PostgresPersistence {
  private pool: Pool | null = null;
  private writeQueues = new Map<string, Promise<void>>();
  public enabled = false;

  private enqueueRoomWrite(roomId: string, label: string, task: () => Promise<unknown>): void {
    const prev = this.writeQueues.get(roomId) ?? Promise.resolve();
    const next = prev
      .then(() => task())
      .then(() => undefined)
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        console.error(`[db] ${label} failed:`, msg);
      });
    this.writeQueues.set(roomId, next);
    void next.finally(() => {
      if (this.writeQueues.get(roomId) === next) {
        this.writeQueues.delete(roomId);
      }
    });
  }

  getPool(): Pool | null {
    return this.pool;
  }

  async init(): Promise<{ connected: boolean; error?: string }> {
    const databaseUrl = process.env.DATABASE_URL?.trim();
    if (!databaseUrl) {
      return { connected: false, error: "DATABASE_URL is not set" };
    }

    const useSsl = !isLocalDatabaseUrl(databaseUrl);
    const pool = new Pool({
      connectionString: databaseUrl,
      ssl: useSsl ? { rejectUnauthorized: false } : undefined,
      connectionTimeoutMillis: 8000,
      max: 10,
    });

    try {
      await pool.query("SELECT 1");
      await this.createTables(pool);
      this.pool = pool;
      this.enabled = true;
      return { connected: true };
    } catch (err) {
      await pool.end().catch(() => undefined);
      return {
        connected: false,
        error: err instanceof Error ? err.message : "Failed to connect to PostgreSQL",
      };
    }
  }

  private async createTables(pool: Pool): Promise<void> {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS rooms (
        id UUID PRIMARY KEY,
        code TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        host_participant_id UUID NOT NULL,
        playback_mode TEXT NOT NULL DEFAULT 'HOST_ONLY',
        voting_mode TEXT NOT NULL DEFAULT 'CLASSIC',
        settings JSONB NOT NULL,
        passcode_hash TEXT,
        status TEXT NOT NULL DEFAULT 'ACTIVE',
        created_at TIMESTAMPTZ NOT NULL,
        ended_at TIMESTAMPTZ
      );

      ALTER TABLE rooms ADD COLUMN IF NOT EXISTS passcode_hash TEXT;
      ALTER TABLE rooms ADD COLUMN IF NOT EXISTS staff_pin_hash TEXT;

      CREATE TABLE IF NOT EXISTS participants (
        id UUID PRIMARY KEY,
        room_id UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
        nickname TEXT NOT NULL,
        role TEXT NOT NULL,
        guest_token_hash TEXT NOT NULL,
        tokens_remaining INT NOT NULL DEFAULT 5,
        karma_score INT NOT NULL DEFAULT 0,
        joined_at TIMESTAMPTZ NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_participants_room_id ON participants(room_id);

      CREATE TABLE IF NOT EXISTS queue_items (
        id UUID PRIMARY KEY,
        room_id UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
        youtube_video_id TEXT NOT NULL,
        title TEXT NOT NULL,
        channel_name TEXT NOT NULL,
        thumbnail_url TEXT NOT NULL,
        duration_sec INT NOT NULL DEFAULT 0,
        skip_segments JSONB NOT NULL DEFAULT '[]'::jsonb,
        added_by_participant_id UUID NOT NULL,
        added_by_nickname TEXT NOT NULL,
        dedication TEXT,
        is_auto_dj BOOLEAN NOT NULL DEFAULT FALSE,
        status TEXT NOT NULL,
        net_votes INT NOT NULL DEFAULT 0,
        votes_by_participant JSONB NOT NULL DEFAULT '{}'::jsonb,
        added_at TIMESTAMPTZ NOT NULL,
        played_at TIMESTAMPTZ
      );

      ALTER TABLE queue_items ADD COLUMN IF NOT EXISTS dedication TEXT;
      ALTER TABLE queue_items ADD COLUMN IF NOT EXISTS is_auto_dj BOOLEAN NOT NULL DEFAULT FALSE;

      CREATE INDEX IF NOT EXISTS idx_queue_items_room_id ON queue_items(room_id);

      CREATE TABLE IF NOT EXISTS accounts (
        id UUID PRIMARY KEY,
        email TEXT UNIQUE NOT NULL,
        display_name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL
      );

      CREATE TABLE IF NOT EXISTS account_sessions (
        token_hash TEXT PRIMARY KEY,
        account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        expires_at TIMESTAMPTZ NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_account_sessions_account_id ON account_sessions(account_id);

      CREATE TABLE IF NOT EXISTS account_favorites (
        account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        youtube_video_id TEXT NOT NULL,
        title TEXT NOT NULL,
        channel_name TEXT NOT NULL,
        duration_sec INT NOT NULL DEFAULT 0,
        added_at TIMESTAMPTZ NOT NULL,
        PRIMARY KEY (account_id, youtube_video_id)
      );

      CREATE TABLE IF NOT EXISTS room_visits (
        room_id UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
        participant_id UUID NOT NULL,
        visited_at TIMESTAMPTZ NOT NULL,
        PRIMARY KEY (room_id, participant_id, visited_at)
      );

      ALTER TABLE rooms ADD COLUMN IF NOT EXISTS owner_account_id UUID
        REFERENCES accounts(id) ON DELETE SET NULL;
      CREATE INDEX IF NOT EXISTS idx_rooms_owner_account_id ON rooms(owner_account_id);

      -- Supabase exposes public tables over its own API; RLS without policies blocks that.
      -- This server connects as the table owner, which RLS does not restrict.
      ALTER TABLE accounts ENABLE ROW LEVEL SECURITY;
      ALTER TABLE account_sessions ENABLE ROW LEVEL SECURITY;
      ALTER TABLE account_favorites ENABLE ROW LEVEL SECURITY;
      ALTER TABLE room_visits ENABLE ROW LEVEL SECURITY;
    `);
  }

  async loadActiveRooms(): Promise<HydratedRoomData[]> {
    if (!this.pool || !this.enabled) return [];

    const roomRows = await this.pool.query(
      `SELECT * FROM rooms WHERE status = 'ACTIVE' ORDER BY created_at DESC LIMIT 100`
    );

    const results: HydratedRoomData[] = [];

    for (const r of roomRows.rows) {
      results.push(await this.hydrateRoomRow(r));
    }

    return results;
  }

  async loadRoomByCode(code: string): Promise<HydratedRoomData | null> {
    if (!this.pool || !this.enabled) return null;
    const res = await this.pool.query(`SELECT * FROM rooms WHERE code = $1 LIMIT 1`, [
      code.toUpperCase(),
    ]);
    if (res.rows.length === 0) return null;
    return this.hydrateRoomRow(res.rows[0]);
  }

  private async hydrateRoomRow(r: Record<string, unknown>): Promise<HydratedRoomData> {
    const rawSettings = (r.settings ?? {}) as Partial<RoomSettings>;
    const passcodeHash = r.passcode_hash ? String(r.passcode_hash) : undefined;
    const staffPinHash = r.staff_pin_hash ? String(r.staff_pin_hash) : undefined;
    const room: Room = {
      id: String(r.id),
      code: String(r.code),
      name: String(r.name),
      hostParticipantId: String(r.host_participant_id),
      playbackMode: r.playback_mode as PlaybackMode,
      votingMode: r.voting_mode as VotingMode,
      settings: {
        maxSongDurationSec: rawSettings.maxSongDurationSec ?? 0,
        maxSongsPerUser: rawSettings.maxSongsPerUser ?? 0,
        skipThresholdRatio: rawSettings.skipThresholdRatio ?? 0.4,
        queueLocked: rawSettings.queueLocked ?? false,
        sponsorBlockEnabled: rawSettings.sponsorBlockEnabled ?? true,
        autoDjEnabled: rawSettings.autoDjEnabled ?? false,
        autoDjLanguage: rawSettings.autoDjLanguage,
        autoDjGenre: rawSettings.autoDjGenre,
        autoDjArtists: rawSettings.autoDjArtists,
        autoDjMinQueue: rawSettings.autoDjMinQueue,
        mysteryMode: rawSettings.mysteryMode ?? false,
        keepActive: rawSettings.keepActive ?? false,
        keepPlayingWhenEmpty: rawSettings.keepPlayingWhenEmpty ?? false,
        smoothFadeEnabled: rawSettings.smoothFadeEnabled ?? false,
        unlisted: rawSettings.unlisted ?? false,
        loopPlaylist: rawSettings.loopPlaylist ?? false,
        approvalRequired: rawSettings.approvalRequired ?? false,
        fairRotation: rawSettings.fairRotation ?? false,
        venueName: rawSettings.venueName,
        venueLogoUrl: rawSettings.venueLogoUrl,
        venueTagline: rawSettings.venueTagline,
        venueWifiName: rawSettings.venueWifiName,
        venueWifiPassword: rawSettings.venueWifiPassword,
        venuePromoText: rawSettings.venuePromoText,
        venueAccentColor: rawSettings.venueAccentColor,
        venueTheme: rawSettings.venueTheme,
        venueCustomHex: rawSettings.venueCustomHex,
        venueMenuUrl: rawSettings.venueMenuUrl,
        venueSocialHandle: rawSettings.venueSocialHandle,
        venueReviewUrl: rawSettings.venueReviewUrl,
        venuePromoSlides: rawSettings.venuePromoSlides,
        venueInterstitialEnabled: rawSettings.venueInterstitialEnabled,
        venueBannerText: rawSettings.venueBannerText,
        venueBannerStyle: rawSettings.venueBannerStyle,
      },
      hasPasscode: Boolean(passcodeHash),
      hasStaffPin: Boolean(staffPinHash),
      hasOwner: Boolean(r.owner_account_id),
      status: r.status as RoomStatus,
      createdAt: new Date(r.created_at as Date).toISOString(),
      endedAt: r.ended_at ? new Date(String(r.ended_at)).toISOString() : undefined,
    };

    const [partRows, itemRows, visitRows] = await Promise.all([
      this.pool!.query(`SELECT * FROM participants WHERE room_id = $1`, [room.id]),
      this.pool!.query(`SELECT * FROM queue_items WHERE room_id = $1 ORDER BY added_at ASC`, [
        room.id,
      ]),
      this.pool!.query(
        `SELECT participant_id, visited_at FROM room_visits WHERE room_id = $1 ORDER BY visited_at ASC`,
        [room.id]
      ),
    ]);

    const participants = partRows.rows.map((p) => ({
      guestTokenHash: String(p.guest_token_hash),
      participant: {
        id: p.id,
        roomId: p.room_id,
        nickname: p.nickname,
        role: p.role as ParticipantRole,
        tokensRemaining: Number(p.tokens_remaining),
        karmaScore: Number(p.karma_score),
        isConnected: false,
        joinedAt: new Date(p.joined_at).toISOString(),
      },
    }));

    const items: QueueItem[] = itemRows.rows.map((q) => ({
      id: q.id,
      roomId: q.room_id,
      youtubeVideoId: q.youtube_video_id,
      title: q.title,
      channelName: q.channel_name,
      thumbnailUrl: q.thumbnail_url,
      durationSec: Number(q.duration_sec),
      skipSegments: (q.skip_segments ?? []) as SkipSegment[],
      addedByParticipantId: q.added_by_participant_id,
      addedByNickname: q.added_by_nickname,
      dedication: q.dedication ?? undefined,
      isAutoDj: Boolean(q.is_auto_dj),
      status: q.status as QueueItemStatus,
      netVotes: Number(q.net_votes),
      votesByParticipant: (q.votes_by_participant ?? {}) as Record<string, number>,
      addedAt: new Date(q.added_at).toISOString(),
      playedAt: q.played_at ? new Date(q.played_at).toISOString() : undefined,
    }));

    return {
      room,
      passcodeHash,
      staffPinHash,
      ownerAccountId: r.owner_account_id ? String(r.owner_account_id) : undefined,
      visits: visitRows.rows.map((v) => ({
        participantId: String(v.participant_id),
        atMs: new Date(v.visited_at).getTime(),
      })),
      participants,
      items,
    };
  }

  saveRoomOwner(roomId: string, accountId: string): void {
    if (!this.pool || !this.enabled) return;
    const pool = this.pool;
    this.enqueueRoomWrite(roomId, "saveRoomOwner", () =>
      pool.query(`UPDATE rooms SET owner_account_id = $2 WHERE id = $1`, [roomId, accountId])
    );
  }

  saveVisit(roomId: string, participantId: string, atMs: number): void {
    if (!this.pool || !this.enabled) return;
    const pool = this.pool;
    this.enqueueRoomWrite(roomId, "saveVisit", () =>
      pool.query(
        `INSERT INTO room_visits (room_id, participant_id, visited_at)
         VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`,
        [roomId, participantId, new Date(atMs)]
      )
    );
  }

  async listOwnedRooms(accountId: string): Promise<OwnedRoomSummary[] | null> {
    if (!this.pool || !this.enabled) return null;
    const res = await this.pool.query(
      `SELECT code, name, status, settings, created_at FROM rooms
       WHERE owner_account_id = $1 ORDER BY created_at DESC LIMIT 100`,
      [accountId]
    );
    return res.rows.map((r) => ({
      code: r.code,
      name: r.name,
      status: r.status as RoomStatus,
      isPersonal: Boolean(r.settings?.unlisted),
      createdAt: new Date(r.created_at).toISOString(),
    }));
  }

  saveRoom(room: Room, passcodeHash?: string, staffPinHash?: string): void {
    if (!this.pool || !this.enabled) return;
    const pool = this.pool;
    this.enqueueRoomWrite(room.id, "saveRoom", () =>
      pool.query(
        `INSERT INTO rooms (id, code, name, host_participant_id, playback_mode, voting_mode, settings, passcode_hash, staff_pin_hash, status, created_at, ended_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
         ON CONFLICT (id) DO UPDATE SET
           name = EXCLUDED.name,
           host_participant_id = EXCLUDED.host_participant_id,
           playback_mode = EXCLUDED.playback_mode,
           voting_mode = EXCLUDED.voting_mode,
           settings = EXCLUDED.settings,
           staff_pin_hash = EXCLUDED.staff_pin_hash,
           status = EXCLUDED.status,
           ended_at = EXCLUDED.ended_at`,
        [
          room.id,
          room.code,
          room.name,
          room.hostParticipantId,
          room.playbackMode,
          room.votingMode,
          JSON.stringify(room.settings),
          passcodeHash ?? null,
          staffPinHash ?? null,
          room.status,
          room.createdAt,
          room.endedAt ?? null,
        ]
      )
    );
  }

  saveParticipant(participant: Participant, guestTokenHash: string): void {
    if (!this.pool || !this.enabled) return;
    const pool = this.pool;
    this.enqueueRoomWrite(participant.roomId, "saveParticipant", () =>
      pool.query(
        `INSERT INTO participants (id, room_id, nickname, role, guest_token_hash, tokens_remaining, karma_score, joined_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (id) DO UPDATE SET
           nickname = EXCLUDED.nickname,
           role = EXCLUDED.role,
           tokens_remaining = EXCLUDED.tokens_remaining,
           karma_score = EXCLUDED.karma_score`,
        [
          participant.id,
          participant.roomId,
          participant.nickname,
          participant.role,
          guestTokenHash,
          participant.tokensRemaining,
          participant.karmaScore,
          participant.joinedAt,
        ]
      )
    );
  }

  saveQueueItem(item: QueueItem): void {
    if (!this.pool || !this.enabled) return;
    const pool = this.pool;
    this.enqueueRoomWrite(item.roomId, "saveQueueItem", () =>
      pool.query(
        `INSERT INTO queue_items (
           id, room_id, youtube_video_id, title, channel_name, thumbnail_url,
           duration_sec, skip_segments, added_by_participant_id, added_by_nickname,
           dedication, is_auto_dj, status, net_votes, votes_by_participant, added_at, played_at
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
         ON CONFLICT (id) DO UPDATE SET
           status = EXCLUDED.status,
           net_votes = EXCLUDED.net_votes,
           votes_by_participant = EXCLUDED.votes_by_participant,
           played_at = EXCLUDED.played_at`,
        [
          item.id,
          item.roomId,
          item.youtubeVideoId,
          item.title,
          item.channelName,
          item.thumbnailUrl,
          item.durationSec,
          JSON.stringify(item.skipSegments),
          item.addedByParticipantId,
          item.addedByNickname,
          item.dedication ?? null,
          Boolean(item.isAutoDj),
          item.status,
          item.netVotes,
          JSON.stringify(item.votesByParticipant),
          item.addedAt,
          item.playedAt ?? null,
        ]
      )
    );
  }

  deleteQueueItem(id: string): void {
    if (!this.pool || !this.enabled) return;
    this.pool
      .query(`DELETE FROM queue_items WHERE id = $1`, [id])
      .catch((err) => console.error("[db] deleteQueueItem failed:", err.message));
  }

  async getGlobalStats(): Promise<{ totalRooms: number; totalSongsPlayed: number } | null> {
    if (!this.pool || !this.enabled) return null;
    try {
      const res = await this.pool.query(`
        SELECT
          (SELECT COUNT(*)::int FROM rooms) AS total_rooms,
          (SELECT COUNT(*)::int FROM queue_items WHERE status IN ('PLAYING', 'PLAYED', 'SKIPPED')) AS total_songs_played
      `);
      const row = res.rows[0];
      return {
        totalRooms: Number(row?.total_rooms ?? 0),
        totalSongsPlayed: Number(row?.total_songs_played ?? 0),
      };
    } catch {
      return null;
    }
  }

  async getSongHighlights(limit = 12): Promise<{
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
  } | null> {
    if (!this.pool || !this.enabled) return null;
    try {
      const [recentRes, favRes] = await Promise.all([
        this.pool.query(
          `SELECT q.youtube_video_id, q.title, q.channel_name, q.thumbnail_url,
                  q.net_votes, q.added_by_nickname, r.code AS room_code, r.name AS room_name,
                  COALESCE(q.played_at, q.added_at) AS played_at
           FROM queue_items q
           JOIN rooms r ON r.id = q.room_id
           WHERE q.status IN ('PLAYING', 'PLAYED', 'SKIPPED')
           ORDER BY COALESCE(q.played_at, q.added_at) DESC
           LIMIT $1`,
          [limit]
        ),
        this.pool.query(
          `SELECT q.youtube_video_id,
                  MAX(q.title) AS title,
                  MAX(q.channel_name) AS channel_name,
                  MAX(q.thumbnail_url) AS thumbnail_url,
                  SUM(q.net_votes)::int AS total_votes,
                  COUNT(*)::int AS play_count
           FROM queue_items q
           WHERE q.status IN ('PLAYING', 'PLAYED', 'SKIPPED')
           GROUP BY q.youtube_video_id
           ORDER BY SUM(q.net_votes) DESC, COUNT(*) DESC
           LIMIT $1`,
          [limit]
        ),
      ]);

      return {
        recent: recentRes.rows.map((r) => ({
          youtubeVideoId: String(r.youtube_video_id),
          title: String(r.title),
          channelName: String(r.channel_name),
          thumbnailUrl: String(r.thumbnail_url),
          netVotes: Number(r.net_votes ?? 0),
          addedByNickname: String(r.added_by_nickname),
          roomCode: String(r.room_code),
          roomName: String(r.room_name),
          playedAt: new Date(String(r.played_at)).toISOString(),
        })),
        favorites: favRes.rows.map((r) => ({
          youtubeVideoId: String(r.youtube_video_id),
          title: String(r.title),
          channelName: String(r.channel_name),
          thumbnailUrl: String(r.thumbnail_url),
          totalVotes: Number(r.total_votes ?? 0),
          playCount: Number(r.play_count ?? 0),
        })),
      };
    } catch {
      return null;
    }
  }
}
