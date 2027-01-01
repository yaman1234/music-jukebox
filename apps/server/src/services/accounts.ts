import crypto from "node:crypto";
import { promisify } from "node:util";
import {
  MAX_FAVORITES,
  extractYouTubeVideoId,
  type AccountInfo,
  type FavoriteSong,
} from "@vibequeue/shared";

const scrypt = promisify(crypto.scrypt) as (
  password: string,
  salt: Buffer,
  keylen: number
) => Promise<Buffer>;

const SESSION_TTL_MS = 90 * 24 * 60 * 60 * 1000; // 90 days
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILED_LOGINS = 10;
const SIGNUP_WINDOW_MS = 60 * 1000;
const MAX_SIGNUPS_PER_WINDOW = 30;
const MIN_PASSWORD = 8;
const MAX_PASSWORD = 200;

export interface StoredAccount extends AccountInfo {
  passwordHash: string;
  createdAt: string;
}

export interface AccountRepository {
  /** Returns false when the email is already registered */
  createAccount(account: StoredAccount): Promise<boolean>;
  findByEmail(email: string): Promise<StoredAccount | null>;
  findBySession(tokenHash: string): Promise<AccountInfo | null>;
  createSession(tokenHash: string, accountId: string, expiresAt: Date): Promise<void>;
  deleteSession(tokenHash: string): Promise<void>;
  listFavorites(accountId: string): Promise<FavoriteSong[]>;
  saveFavorites(accountId: string, songs: FavoriteSong[]): Promise<void>;
  removeFavorites(accountId: string, videoIds: string[]): Promise<void>;
}

/** Used when DATABASE_URL is not configured (local development and tests). */
export class MemoryAccountRepository implements AccountRepository {
  private accounts = new Map<string, StoredAccount>();
  private sessions = new Map<string, { accountId: string; expiresAt: number }>();
  private favorites = new Map<string, Map<string, FavoriteSong>>();

  async createAccount(account: StoredAccount): Promise<boolean> {
    if (await this.findByEmail(account.email)) return false;
    this.accounts.set(account.id, account);
    return true;
  }

  async findByEmail(email: string): Promise<StoredAccount | null> {
    return [...this.accounts.values()].find((a) => a.email === email) ?? null;
  }

  async findBySession(tokenHash: string): Promise<AccountInfo | null> {
    const session = this.sessions.get(tokenHash);
    if (!session || session.expiresAt < Date.now()) return null;
    return this.accounts.get(session.accountId) ?? null;
  }

  async createSession(tokenHash: string, accountId: string, expiresAt: Date): Promise<void> {
    this.sessions.set(tokenHash, { accountId, expiresAt: expiresAt.getTime() });
  }

  async deleteSession(tokenHash: string): Promise<void> {
    this.sessions.delete(tokenHash);
  }

  async listFavorites(accountId: string): Promise<FavoriteSong[]> {
    return [...(this.favorites.get(accountId)?.values() ?? [])]
      .sort((a, b) => b.addedAt.localeCompare(a.addedAt))
      .slice(0, MAX_FAVORITES);
  }

  async saveFavorites(accountId: string, songs: FavoriteSong[]): Promise<void> {
    const mine = this.favorites.get(accountId) ?? new Map<string, FavoriteSong>();
    for (const song of songs) {
      if (!mine.has(song.youtubeVideoId)) mine.set(song.youtubeVideoId, song);
    }
    this.favorites.set(accountId, mine);
  }

  async removeFavorites(accountId: string, videoIds: string[]): Promise<void> {
    for (const id of videoIds) this.favorites.get(accountId)?.delete(id);
  }
}

function hashSessionToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, 64);
  return `${salt.toString("hex")}:${key.toString("hex")}`;
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [saltHex, keyHex] = stored.split(":");
  const expected = Buffer.from(keyHex ?? "", "hex");
  const actual = await scrypt(password, Buffer.from(saltHex ?? "", "hex"), 64);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

function toInfo(account: AccountInfo): AccountInfo {
  return { id: account.id, email: account.email, displayName: account.displayName };
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** Keeps only well-formed songs from untrusted input. */
export function sanitizeFavorites(input: unknown): FavoriteSong[] {
  if (!Array.isArray(input)) return [];
  const songs: FavoriteSong[] = [];
  for (const raw of input.slice(0, MAX_FAVORITES)) {
    if (!raw || typeof raw !== "object") continue;
    const song = raw as Record<string, unknown>;
    const youtubeVideoId = extractYouTubeVideoId(text(song.youtubeVideoId));
    const title = text(song.title).trim().slice(0, 300);
    if (!youtubeVideoId || !title) continue;
    const addedMs = Date.parse(text(song.addedAt));
    const duration = Number(song.durationSec);
    songs.push({
      youtubeVideoId,
      title,
      channelName: text(song.channelName).trim().slice(0, 200) || "YouTube",
      durationSec: Number.isFinite(duration) ? Math.min(86_400, Math.max(0, Math.round(duration))) : 0,
      addedAt: new Date(
        Number.isFinite(addedMs) ? Math.min(addedMs, Date.now()) : Date.now()
      ).toISOString(),
    });
  }
  return songs;
}

type AuthResult =
  | { account: AccountInfo; token: string }
  | { error: string; status: 400 | 401 | 409 | 429 };

export class AccountService {
  private failedLogins = new Map<string, number[]>();
  private recentSignups: number[] = [];
  private decoyHash = hashPassword(crypto.randomUUID());

  constructor(private repo: AccountRepository) {}

  async signUp(input: {
    email?: unknown;
    password?: unknown;
    displayName?: unknown;
  }): Promise<AuthResult> {
    const email = text(input.email).trim().toLowerCase();
    const password = text(input.password);
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return { error: "Enter a valid email address", status: 400 };
    }
    if (password.length < MIN_PASSWORD || password.length > MAX_PASSWORD) {
      return { error: `Password must be at least ${MIN_PASSWORD} characters`, status: 400 };
    }

    const now = Date.now();
    this.recentSignups = this.recentSignups.filter((t) => now - t < SIGNUP_WINDOW_MS);
    if (this.recentSignups.length >= MAX_SIGNUPS_PER_WINDOW) {
      return { error: "Too many sign-ups right now. Try again in a minute.", status: 429 };
    }
    this.recentSignups.push(now);

    const account: StoredAccount = {
      id: crypto.randomUUID(),
      email,
      displayName: text(input.displayName).trim().slice(0, 32) || email.split("@")[0].slice(0, 32),
      passwordHash: await hashPassword(password),
      createdAt: new Date(now).toISOString(),
    };
    if (!(await this.repo.createAccount(account))) {
      return { error: "An account with this email already exists. Sign in instead.", status: 409 };
    }
    return { account: toInfo(account), token: await this.startSession(account.id) };
  }

  async signIn(input: { email?: unknown; password?: unknown }): Promise<AuthResult> {
    const email = text(input.email).trim().toLowerCase().slice(0, 254);
    const password = text(input.password).slice(0, MAX_PASSWORD);
    const now = Date.now();
    const recent = (this.failedLogins.get(email) ?? []).filter((t) => now - t < LOGIN_WINDOW_MS);
    if (recent.length >= MAX_FAILED_LOGINS) {
      return { error: "Too many attempts. Try again in 15 minutes.", status: 429 };
    }
    // Counted before the slow hash check so parallel guesses cannot slip past the limit
    recent.push(now);
    if (!this.failedLogins.has(email) && this.failedLogins.size >= 10_000) {
      const oldest = this.failedLogins.keys().next().value;
      if (oldest !== undefined) this.failedLogins.delete(oldest);
    }
    this.failedLogins.set(email, recent);

    const account = await this.repo.findByEmail(email);
    // Always hash, so response time does not reveal whether the email is registered
    const valid = await verifyPassword(password, account?.passwordHash ?? (await this.decoyHash));
    if (!account || !valid) {
      return { error: "Wrong email or password", status: 401 };
    }
    this.failedLogins.delete(email);
    return { account: toInfo(account), token: await this.startSession(account.id) };
  }

  async signOut(token: string): Promise<void> {
    await this.repo.deleteSession(hashSessionToken(token));
  }

  async resolve(token: unknown): Promise<AccountInfo | null> {
    if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) return null;
    const account = await this.repo.findBySession(hashSessionToken(token));
    return account ? toInfo(account) : null;
  }

  /** Applies a device's pending changes, then returns the account's full list. */
  async syncFavorites(accountId: string, add: unknown, remove: unknown): Promise<FavoriteSong[]> {
    const removeIds = (Array.isArray(remove) ? remove : [])
      .slice(0, MAX_FAVORITES)
      .filter((id): id is string => typeof id === "string" && id.length <= 20);
    const songs = sanitizeFavorites(add);
    if (removeIds.length > 0) await this.repo.removeFavorites(accountId, removeIds);
    if (songs.length > 0) await this.repo.saveFavorites(accountId, songs);
    return this.repo.listFavorites(accountId);
  }

  private async startSession(accountId: string): Promise<string> {
    const token = crypto.randomBytes(32).toString("hex");
    await this.repo.createSession(
      hashSessionToken(token),
      accountId,
      new Date(Date.now() + SESSION_TTL_MS)
    );
    return token;
  }
}
