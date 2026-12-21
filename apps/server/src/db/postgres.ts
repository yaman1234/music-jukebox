import { Pool } from "pg";
import type {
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
  public enabled = false;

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
    const room: Room = {
      id: String(r.id),
      code: String(r.code),
      name: String(r.name),
      hostParticipantId: String(r.host_participant_id),
      playbackMode: r.playback_mode as PlaybackMode,
      votingMode: r.voting_mode as VotingMode,
      settings: {
        maxSongDurationSec: rawSettings.maxSongDurationSec ?? 600,
        maxSongsPerUser: rawSettings.maxSongsPerUser ?? 5,
        skipThresholdRatio: rawSettings.skipThresholdRatio ?? 0.4,
        queueLocked: rawSettings.queueLocked ?? false,
        sponsorBlockEnabled: rawSettings.sponsorBlockEnabled ?? true,
        autoDjEnabled: rawSettings.autoDjEnabled ?? false,
        mysteryMode: rawSettings.mysteryMode ?? false,
      },
      hasPasscode: Boolean(passcodeHash),
      status: r.status as RoomStatus,
      createdAt: new Date(String(r.created_at)).toISOString(),
      endedAt: r.ended_at ? new Date(String(r.ended_at)).toISOString() : undefined,
    };

    const [partRows, itemRows] = await Promise.all([
      this.pool!.query(`SELECT * FROM participants WHERE room_id = $1`, [room.id]),
      this.pool!.query(`SELECT * FROM queue_items WHERE room_id = $1 ORDER BY added_at ASC`, [
        room.id,
      ]),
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

    return { room, passcodeHash, participants, items };
  }

  saveRoom(room: Room, passcodeHash?: string): void {
    if (!this.pool || !this.enabled) return;
    this.pool
      .query(
        `INSERT INTO rooms (id, code, name, host_participant_id, playback_mode, voting_mode, settings, passcode_hash, status, created_at, ended_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         ON CONFLICT (id) DO UPDATE SET
           name = EXCLUDED.name,
           host_participant_id = EXCLUDED.host_participant_id,
           playback_mode = EXCLUDED.playback_mode,
           voting_mode = EXCLUDED.voting_mode,
           settings = EXCLUDED.settings,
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
          room.status,
          room.createdAt,
          room.endedAt ?? null,
        ]
      )
      .catch((err) => console.error("[db] saveRoom failed:", err.message));
  }

  saveParticipant(participant: Participant, guestTokenHash: string): void {
    if (!this.pool || !this.enabled) return;
    this.pool
      .query(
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
      .catch((err) => console.error("[db] saveParticipant failed:", err.message));
  }

  saveQueueItem(item: QueueItem): void {
    if (!this.pool || !this.enabled) return;
    this.pool
      .query(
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
      .catch((err) => console.error("[db] saveQueueItem failed:", err.message));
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
}
