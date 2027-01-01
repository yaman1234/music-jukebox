"use client";

import { useEffect, useSyncExternalStore } from "react";
import { MAX_FAVORITES, type FavoriteSong } from "@vibequeue/shared";
import { accountFetch, getAccountToken, useAccount } from "./account";

const SONGS_KEY = "vq_favorites";
/** Changes the account has not confirmed yet, so they survive being offline */
const PENDING_KEY = "vq_favorites_pending";
const EMPTY: FavoriteSong[] = [];

type Pending = Record<string, "add" | "remove">;

let songs: FavoriteSong[] = EMPTY;
let loaded = false;
let syncing = false;
let syncAgain = false;
let syncedAccountId: string | null = null;
const listeners = new Set<() => void>();

function read<T>(key: string, fallback: T): T {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? "null") as T | null) ?? fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or blocked: favourites still work until the page closes
  }
}

function setSongs(next: FavoriteSong[]): void {
  songs = next.slice(0, MAX_FAVORITES);
  write(SONGS_KEY, songs);
  for (const listener of listeners) listener();
}

function load(): void {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  const saved = read<unknown>(SONGS_KEY, EMPTY);
  songs = Array.isArray(saved)
    ? (saved as FavoriteSong[]).filter((s) => s && typeof s.youtubeVideoId === "string")
    : EMPTY;
}

async function sync(): Promise<void> {
  if (!getAccountToken()) return;
  if (syncing) {
    syncAgain = true;
    return;
  }
  syncing = true;
  const sent = read<Pending>(PENDING_KEY, {});
  try {
    const { favorites } = await accountFetch<{ favorites: FavoriteSong[] }>(
      "/api/me/favorites/sync",
      {
        add: songs.filter((s) => sent[s.youtubeVideoId] === "add"),
        remove: Object.keys(sent).filter((id) => sent[id] === "remove"),
      }
    );
    // Keep whatever changed while the request was in flight
    const now = read<Pending>(PENDING_KEY, {});
    const left = Object.fromEntries(
      Object.entries(now).filter(([id, change]) => sent[id] !== change)
    ) as Pending;
    write(PENDING_KEY, left);
    setSongs([
      ...songs.filter((s) => left[s.youtubeVideoId] === "add"),
      ...favorites.filter((s) => !left[s.youtubeVideoId]),
    ]);
  } catch {
    // Pending changes are kept and sent next time
  } finally {
    syncing = false;
    if (syncAgain) {
      syncAgain = false;
      void sync();
    }
  }
}

/** Adds or removes a song. Returns true when it is now a favourite. */
export function toggleFavorite(song: Omit<FavoriteSong, "addedAt">): boolean {
  load();
  const exists = songs.some((s) => s.youtubeVideoId === song.youtubeVideoId);
  if (getAccountToken()) {
    write(PENDING_KEY, {
      ...read<Pending>(PENDING_KEY, {}),
      [song.youtubeVideoId]: exists ? "remove" : "add",
    });
  }
  setSongs(
    exists
      ? songs.filter((s) => s.youtubeVideoId !== song.youtubeVideoId)
      : [
          {
            youtubeVideoId: song.youtubeVideoId,
            title: song.title,
            channelName: song.channelName,
            durationSec: song.durationSec,
            addedAt: new Date().toISOString(),
          },
          ...songs,
        ]
  );
  void sync();
  return !exists;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useFavorites(): FavoriteSong[] {
  const account = useAccount();

  useEffect(() => {
    if (loaded) return;
    load();
    for (const listener of listeners) listener();
  }, []);

  useEffect(() => {
    const id = account?.id ?? null;
    if (id === syncedAccountId) return;
    syncedAccountId = id;
    if (id) void sync();
  }, [account?.id]);

  return useSyncExternalStore(
    subscribe,
    () => songs,
    () => EMPTY
  );
}

/** Just signed in: move the songs saved on this device into the account. */
export function addLocalFavoritesToAccount(): void {
  load();
  const pending = read<Pending>(PENDING_KEY, {});
  for (const s of songs) pending[s.youtubeVideoId] = "add";
  write(PENDING_KEY, pending);
  void sync();
}

/** Just signed out: the songs stay in the account, not on a possibly shared device. */
export function clearLocalFavorites(): void {
  write(PENDING_KEY, {});
  setSongs(EMPTY);
}
