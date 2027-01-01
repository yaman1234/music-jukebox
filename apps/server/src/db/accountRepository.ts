import type { Pool } from "pg";
import { MAX_FAVORITES, type AccountInfo, type FavoriteSong } from "@vibequeue/shared";
import type { AccountRepository, StoredAccount } from "../services/accounts.js";

export class PostgresAccountRepository implements AccountRepository {
  constructor(private pool: Pool) {}

  async createAccount(a: StoredAccount): Promise<boolean> {
    const res = await this.pool.query(
      `INSERT INTO accounts (id, email, display_name, password_hash, created_at)
       VALUES ($1,$2,$3,$4,$5) ON CONFLICT (email) DO NOTHING`,
      [a.id, a.email, a.displayName, a.passwordHash, a.createdAt]
    );
    return res.rowCount === 1;
  }

  async findByEmail(email: string): Promise<StoredAccount | null> {
    const res = await this.pool.query(`SELECT * FROM accounts WHERE email = $1`, [email]);
    const r = res.rows[0];
    if (!r) return null;
    return {
      id: r.id,
      email: r.email,
      displayName: r.display_name,
      passwordHash: r.password_hash,
      createdAt: new Date(r.created_at).toISOString(),
    };
  }

  async findBySession(tokenHash: string): Promise<AccountInfo | null> {
    const res = await this.pool.query(
      `SELECT a.id, a.email, a.display_name
       FROM account_sessions s JOIN accounts a ON a.id = s.account_id
       WHERE s.token_hash = $1 AND s.expires_at > now()`,
      [tokenHash]
    );
    const r = res.rows[0];
    return r ? { id: r.id, email: r.email, displayName: r.display_name } : null;
  }

  async createSession(tokenHash: string, accountId: string, expiresAt: Date): Promise<void> {
    await this.pool.query(
      `DELETE FROM account_sessions WHERE account_id = $1 AND expires_at <= now()`,
      [accountId]
    );
    await this.pool.query(
      `INSERT INTO account_sessions (token_hash, account_id, expires_at) VALUES ($1,$2,$3)`,
      [tokenHash, accountId, expiresAt]
    );
  }

  async deleteSession(tokenHash: string): Promise<void> {
    await this.pool.query(`DELETE FROM account_sessions WHERE token_hash = $1`, [tokenHash]);
  }

  async listFavorites(accountId: string): Promise<FavoriteSong[]> {
    const res = await this.pool.query(
      `SELECT * FROM account_favorites WHERE account_id = $1 ORDER BY added_at DESC LIMIT $2`,
      [accountId, MAX_FAVORITES]
    );
    return res.rows.map((r) => ({
      youtubeVideoId: r.youtube_video_id,
      title: r.title,
      channelName: r.channel_name,
      durationSec: Number(r.duration_sec),
      addedAt: new Date(r.added_at).toISOString(),
    }));
  }

  async saveFavorites(accountId: string, songs: FavoriteSong[]): Promise<void> {
    await this.pool.query(
      `INSERT INTO account_favorites
         (account_id, youtube_video_id, title, channel_name, duration_sec, added_at)
       SELECT $1, * FROM unnest($2::text[], $3::text[], $4::text[], $5::int[], $6::timestamptz[])
       ON CONFLICT (account_id, youtube_video_id) DO NOTHING`,
      [
        accountId,
        songs.map((s) => s.youtubeVideoId),
        songs.map((s) => s.title),
        songs.map((s) => s.channelName),
        songs.map((s) => s.durationSec),
        songs.map((s) => s.addedAt),
      ]
    );
  }

  async removeFavorites(accountId: string, videoIds: string[]): Promise<void> {
    await this.pool.query(
      `DELETE FROM account_favorites WHERE account_id = $1 AND youtube_video_id = ANY($2::text[])`,
      [accountId, videoIds]
    );
  }
}
