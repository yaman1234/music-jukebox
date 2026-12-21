"use client";

import { useEffect, useState } from "react";
import { ListMusic, Loader2, Lock, Plus, Search, X } from "lucide-react";
import {
  extractYouTubePlaylistId,
  extractYouTubeVideoId,
  formatDuration,
  type YouTubeSearchResult,
} from "@vibequeue/shared";

const SERVER_URL = process.env.NEXT_PUBLIC_SERVER_URL ?? "http://localhost:4000";

interface AddSongPanelProps {
  isAdmin: boolean;
  disabled: boolean;
  lockedForGuest: boolean;
  adding: boolean;
  onAddSong: (payload: {
    urlOrId: string;
    title?: string;
    channelName?: string;
    durationSec?: number;
  }) => void;
  onImportPlaylist: (playlistUrlOrId: string) => void;
}

export function AddSongPanel({
  isAdmin,
  disabled,
  lockedForGuest,
  adding,
  onAddSong,
  onImportPlaylist,
}: AddSongPanelProps) {
  const [input, setInput] = useState("");
  const [results, setResults] = useState<YouTubeSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchNotice, setSearchNotice] = useState<string | null>(null);

  const detectedVideoId = extractYouTubeVideoId(input);
  const detectedPlaylistId = isAdmin && !detectedVideoId ? extractYouTubePlaylistId(input) : null;

  useEffect(() => {
    const trimmed = input.trim();
    if (!trimmed || detectedVideoId || detectedPlaylistId || trimmed.length < 2) {
      setResults([]);
      setSearchNotice(null);
      setSearching(false);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setSearching(true);
      setSearchNotice(null);
      try {
        const res = await fetch(`${SERVER_URL}/api/youtube/search?q=${encodeURIComponent(trimmed)}`, {
          signal: controller.signal,
        });
        if (!res.ok) throw new Error("Search failed");
        const data = (await res.json()) as {
          results: YouTubeSearchResult[];
          apiKeyConfigured: boolean;
          error?: string;
        };
        setResults(data.results ?? []);
        if (data.error) {
          setSearchNotice(data.error);
        } else if ((data.results ?? []).length === 0) {
          setSearchNotice("No embeddable YouTube tracks found for that search.");
        }
      } catch (err) {
        if ((err as Error).name !== "AbortError") {
          setSearchNotice("Could not search YouTube right now. Try pasting a YouTube URL.");
        }
      } finally {
        setSearching(false);
      }
    }, 500);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [input, detectedVideoId, detectedPlaylistId]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (disabled || !input.trim()) return;
    if (detectedPlaylistId) {
      onImportPlaylist(input.trim());
      setInput("");
      setResults([]);
      setSearchNotice(null);
    } else if (detectedVideoId) {
      onAddSong({ urlOrId: input.trim() });
      setInput("");
      setResults([]);
      setSearchNotice(null);
    } else if (results.length > 0) {
      const top = results[0];
      onAddSong({
        urlOrId: top.videoId,
        title: top.title,
        channelName: top.channelName,
        durationSec: top.durationSec,
      });
      setInput("");
      setResults([]);
      setSearchNotice(null);
    }
  }

  function handleSelectResult(item: YouTubeSearchResult) {
    if (disabled) return;
    onAddSong({
      urlOrId: item.videoId,
      title: item.title,
      channelName: item.channelName,
      durationSec: item.durationSec,
    });
    setInput("");
    setResults([]);
    setSearchNotice(null);
  }

  if (lockedForGuest) {
    return (
      <div className="mb-6 flex items-center gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
        <Lock className="h-4 w-4 shrink-0" />
        <span>The host has locked the queue. You can still vote on upcoming songs!</span>
      </div>
    );
  }

  return (
    <div className="mb-6">
      <form onSubmit={handleSubmit} className="flex gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
          <input
            type="text"
            placeholder={
              isAdmin
                ? "Search YouTube, paste a video URL, or paste a playlist URL..."
                : "Search YouTube or paste a YouTube URL / video ID..."
            }
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={disabled}
            className="w-full rounded-xl border border-zinc-700 bg-zinc-950 py-2.5 pl-10 pr-9 text-sm outline-none focus:border-violet-500 disabled:opacity-50"
          />
          {input && (
            <button
              type="button"
              onClick={() => {
                setInput("");
                setResults([]);
                setSearchNotice(null);
              }}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-zinc-500 hover:text-zinc-200"
              aria-label="Clear input"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <button
          type="submit"
          disabled={disabled || adding || (!detectedVideoId && !detectedPlaylistId && results.length === 0)}
          className="flex items-center gap-1.5 rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-violet-500 disabled:opacity-50"
        >
          {adding ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : detectedPlaylistId ? (
            <ListMusic className="h-4 w-4" />
          ) : (
            <Plus className="h-4 w-4" />
          )}
          <span>
            {detectedPlaylistId ? "Import Playlist" : detectedVideoId ? "Add URL" : "Add"}
          </span>
        </button>
      </form>

      {searching && (
        <div className="mt-2 flex items-center gap-2 px-1 text-xs text-zinc-400">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          <span>Searching YouTube...</span>
        </div>
      )}

      {searchNotice && !searching && (
        <p className="mt-2 px-1 text-xs text-zinc-400">{searchNotice}</p>
      )}

      {results.length > 0 && (
        <ul className="mt-2 divide-y divide-zinc-800 overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900/90">
          {results.map((item) => (
            <li
              key={item.videoId}
              className="flex items-center gap-3 p-2.5 transition hover:bg-zinc-800/60"
            >
              <img
                src={item.thumbnailUrl}
                alt={item.title}
                className="h-11 w-20 shrink-0 rounded-lg object-cover"
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-zinc-100">{item.title}</p>
                <p className="truncate text-xs text-zinc-400">
                  {item.channelName}
                  {item.durationSec > 0 ? ` · ${formatDuration(item.durationSec)}` : ""}
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleSelectResult(item)}
                disabled={adding}
                className="flex shrink-0 items-center gap-1 rounded-lg bg-violet-600/20 px-3 py-1.5 text-xs font-semibold text-violet-300 ring-1 ring-violet-500/30 transition hover:bg-violet-600 hover:text-white disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" /> Queue
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
