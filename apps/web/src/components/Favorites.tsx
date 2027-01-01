"use client";

import { useState } from "react";
import { Check, Heart, Plus } from "lucide-react";
import { formatDuration, getYouTubeThumbnail, type FavoriteSong } from "@vibequeue/shared";
import { useAccount } from "@/lib/account";
import { toggleFavorite, useFavorites } from "@/lib/favorites";

export function FavoriteButton({
  song,
  className = "",
}: {
  song: Omit<FavoriteSong, "addedAt">;
  className?: string;
}) {
  const saved = useFavorites().some((s) => s.youtubeVideoId === song.youtubeVideoId);
  const label = saved ? "Remove from favourites" : "Save to favourites";
  return (
    <button
      type="button"
      onClick={() => toggleFavorite(song)}
      aria-pressed={saved}
      aria-label={label}
      title={label}
      className={`shrink-0 rounded-lg p-2 transition sm:p-1.5 ${
        saved ? "text-rose-400" : "text-zinc-500 hover:bg-zinc-800 hover:text-rose-300"
      } ${className}`}
    >
      <Heart className={`h-4 w-4 sm:h-3.5 sm:w-3.5 ${saved ? "fill-current" : ""}`} />
    </button>
  );
}

interface FavoritesPanelProps {
  /** Songs already playing, queued or waiting for approval */
  activeVideoIds: Set<string>;
  disabled: boolean;
  onAdd: (song: FavoriteSong) => void;
  onSignIn: () => void;
}

export function FavoritesPanel({ activeVideoIds, disabled, onAdd, onSignIn }: FavoritesPanelProps) {
  const favorites = useFavorites();
  const account = useAccount();
  const [filter, setFilter] = useState("");
  const query = filter.trim().toLowerCase();
  const visible = query
    ? favorites.filter((s) => `${s.title} ${s.channelName}`.toLowerCase().includes(query))
    : favorites;

  return (
    <section className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-3">
      <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
        Your favourites ({favorites.length})
      </h2>
      <p className="mb-2.5 mt-1 text-[11px] text-zinc-500">
        {account ? (
          "Saved to your account. Available in every room on any device."
        ) : (
          <>
            Saved on this device, for every room.{" "}
            <button
              type="button"
              onClick={onSignIn}
              className="font-medium text-violet-400 hover:text-violet-300"
            >
              Sign in to keep them on all your devices
            </button>
          </>
        )}
      </p>
      {favorites.length > 8 && (
        <input
          type="search"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Find a favourite"
          aria-label="Find a favourite"
          className="mb-2.5 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm outline-none focus:border-violet-500"
        />
      )}
      {visible.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-800 p-6 text-center text-sm text-zinc-500">
          {favorites.length === 0
            ? "No favourites yet. Tap the heart on any song to keep it here."
            : "No favourites match that search."}
        </div>
      ) : (
        <ul className="max-h-[calc(100dvh-280px)] min-h-[200px] space-y-2 overflow-y-auto pr-1">
          {visible.map((song) => {
            const active = activeVideoIds.has(song.youtubeVideoId);
            return (
              <li
                key={song.youtubeVideoId}
                className="flex items-center gap-2.5 rounded-xl border border-zinc-800 bg-zinc-950/60 p-2.5"
              >
                <img
                  src={getYouTubeThumbnail(song.youtubeVideoId)}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  className="h-11 w-16 shrink-0 rounded-lg object-cover"
                />
                <div className="min-w-0 flex-1">
                  <p className="break-words text-sm font-medium leading-snug text-zinc-200">
                    {song.title}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-zinc-400">
                    {song.channelName}
                    {song.durationSec > 0 ? ` · ${formatDuration(song.durationSec)}` : ""}
                  </p>
                </div>
                <FavoriteButton song={song} />
                <button
                  type="button"
                  onClick={() => onAdd(song)}
                  disabled={active || disabled}
                  className="flex shrink-0 items-center gap-1 rounded-lg bg-violet-600/20 px-2.5 py-1.5 text-xs font-semibold text-violet-300 ring-1 ring-violet-500/30 transition hover:bg-violet-600 hover:text-white disabled:pointer-events-none disabled:opacity-50"
                >
                  {active ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                  {active ? "In queue" : "Queue"}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
