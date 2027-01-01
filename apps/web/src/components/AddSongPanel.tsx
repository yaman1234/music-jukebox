"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  ListMusic,
  Loader2,
  Lock,
  MessageSquareHeart,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import {
  extractYouTubePlaylistId,
  extractYouTubeVideoId,
  formatDuration,
  type YouTubeSearchResult,
} from "@vibequeue/shared";

import { FavoriteButton } from "./Favorites";

const SERVER_URL = process.env.NEXT_PUBLIC_SERVER_URL ?? "http://localhost:4000";

interface AddSongPanelProps {
  roomCode: string;
  autoDjPrefKey?: string;
  isAdmin: boolean;
  disabled: boolean;
  lockedForGuest: boolean;
  adding: boolean;
  nowPlayingVideoId?: string | null;
  queuedVideoIds?: Set<string>;
  onAddSong: (payload: {
    urlOrId: string;
    title?: string;
    channelName?: string;
    durationSec?: number;
    dedication?: string;
  }) => void;
  onImportPlaylist: (playlistUrlOrId: string) => void;
}

export function AddSongPanel({
  roomCode,
  autoDjPrefKey = "",
  isAdmin,
  disabled,
  lockedForGuest,
  adding,
  nowPlayingVideoId,
  queuedVideoIds,
  onAddSong,
  onImportPlaylist,
}: AddSongPanelProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [input, setInput] = useState("");
  const [dedication, setDedication] = useState("");
  const [showDedication, setShowDedication] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [results, setResults] = useState<YouTubeSearchResult[]>([]);
  const [suggestions, setSuggestions] = useState<YouTubeSearchResult[]>([]);
  const [suggestionsLabel, setSuggestionsLabel] = useState("Suggested for this room");
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const suggestionsLoadedKeyRef = useRef<string | null>(null);
  const [addedIds, setAddedIds] = useState<Set<string>>(() => new Set());
  const [searching, setSearching] = useState(false);
  const [searchNotice, setSearchNotice] = useState<string | null>(null);

  const detectedVideoId = extractYouTubeVideoId(input);
  const detectedPlaylistId = isAdmin && !detectedVideoId ? extractYouTubePlaylistId(input) : null;

  useEffect(() => {
    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDropdownOpen(false);
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  const fetchSuggestions = useCallback(
    async (force = false) => {
      if (!roomCode) return;
      const cacheKey = `${roomCode}:${autoDjPrefKey}`;
      if (!force && suggestionsLoadedKeyRef.current === cacheKey && suggestions.length > 0) {
        return;
      }
      setLoadingSuggestions(true);
      try {
        const res = await fetch(`${SERVER_URL}/api/rooms/${encodeURIComponent(roomCode)}/suggestions`);
        if (!res.ok) return;
        const data = (await res.json()) as {
          suggestions?: YouTubeSearchResult[];
          label?: string;
        };
        setSuggestions(data.suggestions ?? []);
        if (data.label) setSuggestionsLabel(data.label);
        suggestionsLoadedKeyRef.current = cacheKey;
      } catch {
        // Ignore suggestion fetch failures silently
      } finally {
        setLoadingSuggestions(false);
      }
    },
    [roomCode, autoDjPrefKey, suggestions.length]
  );

  // Reset cached suggestions whenever Auto-DJ preferences change
  useEffect(() => {
    suggestionsLoadedKeyRef.current = null;
    if (dropdownOpen && !input.trim()) {
      void fetchSuggestions(true);
    }
  }, [autoDjPrefKey]); // eslint-disable-line react-hooks/exhaustive-deps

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
        setAddedIds(new Set());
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
    const cleanDedication = dedication.trim() || undefined;
    if (detectedPlaylistId) {
      onImportPlaylist(input.trim());
      setInput("");
      setResults([]);
      setSearchNotice(null);
    } else if (detectedVideoId) {
      onAddSong({ urlOrId: input.trim(), dedication: cleanDedication });
      setInput("");
      setDedication("");
      setShowDedication(false);
      setResults([]);
      setSearchNotice(null);
    } else if (results.length > 0) {
      const top = results[0];
      onAddSong({
        urlOrId: top.videoId,
        title: top.title,
        channelName: top.channelName,
        durationSec: top.durationSec,
        dedication: cleanDedication,
      });
      setInput("");
      setDedication("");
      setShowDedication(false);
      setResults([]);
      setSearchNotice(null);
    }
  }

  function handleSelectResult(item: YouTubeSearchResult) {
    if (
      disabled ||
      addedIds.has(item.videoId) ||
      item.videoId === nowPlayingVideoId ||
      queuedVideoIds?.has(item.videoId)
    ) {
      return;
    }
    onAddSong({
      urlOrId: item.videoId,
      title: item.title,
      channelName: item.channelName,
      durationSec: item.durationSec,
      dedication: dedication.trim() || undefined,
    });
    setAddedIds((prev) => {
      const next = new Set(prev);
      next.add(item.videoId);
      return next;
    });
    setDedication("");
    setShowDedication(false);
  }

  const isShowingSuggestions = !input.trim() && !detectedVideoId && !detectedPlaylistId;
  const displayedItems = isShowingSuggestions ? suggestions : results;

  function handleBatchAddTop(count: number) {
    if (disabled || !isAdmin) return;
    const eligible = displayedItems
      .filter(
        (item) =>
          !addedIds.has(item.videoId) &&
          item.videoId !== nowPlayingVideoId &&
          !queuedVideoIds?.has(item.videoId)
      )
      .slice(0, count);
    if (eligible.length === 0) return;
    const newlyAdded = new Set(addedIds);
    for (const item of eligible) {
      onAddSong({
        urlOrId: item.videoId,
        title: item.title,
        channelName: item.channelName,
        durationSec: item.durationSec,
      });
      newlyAdded.add(item.videoId);
    }
    setAddedIds(newlyAdded);
  }

  if (lockedForGuest) {
    return (
      <div className="mb-3 flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
        <Lock className="h-3.5 w-3.5 shrink-0" />
        <span>The host has locked the queue. You can still vote on upcoming songs!</span>
      </div>
    );
  }

  return (
    <div ref={containerRef} className="relative mb-2.5 sm:mb-3">
      <form onSubmit={handleSubmit} className="flex gap-1.5 sm:gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
          <input
            type="text"
            placeholder="Search or paste YouTube URL"
            value={input}
            onFocus={() => {
              setDropdownOpen(true);
              if (!input.trim()) {
                void fetchSuggestions(false);
              }
            }}
            onChange={(e) => {
              setInput(e.target.value);
              setDropdownOpen(true);
              if (!e.target.value.trim()) {
                void fetchSuggestions(false);
              }
            }}
            disabled={disabled}
            className="w-full rounded-xl border border-zinc-700 bg-zinc-950 py-2 pl-9 pr-8 text-sm outline-none focus:border-violet-500 disabled:opacity-50"
          />
          {input && (
            <button
              type="button"
              onClick={() => {
                setInput("");
                setResults([]);
                setAddedIds(new Set());
                setSearchNotice(null);
                setDropdownOpen(false);
              }}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-zinc-500 hover:text-zinc-200"
              aria-label="Clear input"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={() => setShowDedication((s) => !s)}
          disabled={disabled}
          className={`flex items-center gap-1 rounded-xl px-2.5 py-2 text-xs font-medium ring-1 transition ${
            showDedication || dedication.trim()
              ? "bg-pink-500/20 text-pink-300 ring-pink-500/40"
              : "bg-zinc-900 text-zinc-400 ring-zinc-700 hover:text-white"
          }`}
          title="Add a song dedication / shoutout"
        >
          <MessageSquareHeart className="h-4 w-4" />
        </button>
        <button
          type="submit"
          disabled={disabled || adding || (!detectedVideoId && !detectedPlaylistId && results.length === 0)}
          className="flex items-center gap-1.5 rounded-xl bg-violet-600 px-3.5 py-2 text-sm font-semibold text-white transition hover:bg-violet-500 disabled:opacity-50"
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

      {showDedication && (
        <div className="mt-2">
          <input
            type="text"
            maxLength={120}
            placeholder={'Add a shoutout (e.g. "For Sarah\'s birthday 🎂")...'}
            value={dedication}
            onChange={(e) => setDedication(e.target.value)}
            className="w-full rounded-xl border border-pink-500/30 bg-zinc-950 px-3.5 py-2 text-xs text-zinc-100 outline-none focus:border-pink-400"
          />
        </div>
      )}

      {dropdownOpen &&
        (searching ||
          loadingSuggestions ||
          searchNotice ||
          displayedItems.length > 0) && (
        <div className="absolute inset-x-0 top-full z-30 mt-2 overflow-hidden rounded-xl border border-zinc-700/90 bg-zinc-950/95 shadow-2xl backdrop-blur-md">
          {(searching || (isShowingSuggestions && loadingSuggestions)) && (
            <div className="flex items-center gap-2 px-3.5 py-3 text-xs text-zinc-400">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>
                {isShowingSuggestions
                  ? "Loading Auto-DJ suggestions..."
                  : "Searching YouTube..."}
              </span>
            </div>
          )}

          {!isShowingSuggestions && searchNotice && !searching && (
            <p className="px-3.5 py-3 text-xs text-zinc-400">{searchNotice}</p>
          )}

          {displayedItems.length > 0 && (
            <>
              <div className="flex items-center justify-between gap-2 border-b border-zinc-800/90 bg-zinc-900/80 px-3 py-1.5 text-[11px] text-zinc-400">
                <span className="flex min-w-0 items-center gap-1.5 truncate">
                  {isShowingSuggestions ? (
                    <>
                      <Sparkles className="h-3 w-3 shrink-0 text-violet-400" />
                      <span className="truncate font-medium text-zinc-200">{suggestionsLabel}</span>
                    </>
                  ) : (
                    <span className="truncate">
                      {displayedItems.length} results · tap{" "}
                      <strong className="text-zinc-200">+ Queue</strong> to add multiple
                    </span>
                  )}
                </span>
                <div className="flex shrink-0 items-center gap-1.5">
                  {isShowingSuggestions && (
                    <button
                      type="button"
                      onClick={() => void fetchSuggestions(true)}
                      disabled={loadingSuggestions}
                      className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-zinc-300 transition hover:bg-zinc-800 hover:text-white disabled:opacity-40"
                      title="Refresh suggestions"
                    >
                      <RefreshCw
                        className={`h-3 w-3 ${loadingSuggestions ? "animate-spin" : ""}`}
                      />
                    </button>
                  )}
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => handleBatchAddTop(5)}
                      disabled={
                        adding ||
                        displayedItems.every(
                          (r) =>
                            addedIds.has(r.videoId) ||
                            r.videoId === nowPlayingVideoId ||
                            queuedVideoIds?.has(r.videoId)
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-md bg-violet-600/20 px-2 py-0.5 text-[11px] font-semibold text-violet-300 ring-1 ring-violet-500/30 transition hover:bg-violet-600 hover:text-white disabled:opacity-40"
                      title="Queue top 5 available results at once"
                    >
                      <Plus className="h-3 w-3" /> Top 5
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setDropdownOpen(false)}
                    className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-zinc-300 transition hover:bg-zinc-800 hover:text-white"
                  >
                    <span>Done</span>
                    <X className="h-3 w-3" />
                  </button>
                </div>
              </div>
              <ul className="max-h-[420px] divide-y divide-zinc-800/90 overflow-y-auto">
                {displayedItems.map((item) => {
                  const isPlayingNow = item.videoId === nowPlayingVideoId;
                  const isInQueue = Boolean(queuedVideoIds?.has(item.videoId));
                  const isAdded = addedIds.has(item.videoId);
                  const isBlocked = isPlayingNow || isInQueue || isAdded;
                  return (
                    <li
                      key={item.videoId}
                      className="flex items-start gap-2.5 p-2.5 transition hover:bg-zinc-800/70 sm:items-center sm:gap-3"
                    >
                      <img
                        src={item.thumbnailUrl}
                        alt={item.title}
                        loading="lazy"
                        decoding="async"
                        className="h-12 w-20 shrink-0 rounded-lg object-cover sm:h-11"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="break-words text-sm font-medium leading-snug text-zinc-100">
                          {item.title}
                        </p>
                        <p className="mt-0.5 truncate text-xs text-zinc-400">
                          {item.channelName}
                          {item.durationSec > 0 ? ` · ${formatDuration(item.durationSec)}` : ""}
                        </p>
                      </div>
                      <FavoriteButton
                        song={{
                          youtubeVideoId: item.videoId,
                          title: item.title,
                          channelName: item.channelName,
                          durationSec: item.durationSec,
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => handleSelectResult(item)}
                        disabled={adding || isBlocked}
                        className={`flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold ring-1 transition sm:px-3 ${
                          isPlayingNow
                            ? "bg-violet-500/20 text-violet-200 ring-violet-500/40"
                            : isInQueue || isAdded
                              ? "bg-emerald-500/20 text-emerald-300 ring-emerald-500/40"
                              : "bg-violet-600/20 text-violet-300 ring-violet-500/30 hover:bg-violet-600 hover:text-white disabled:opacity-50"
                        }`}
                      >
                        {isPlayingNow ? (
                          <span>Playing</span>
                        ) : isInQueue ? (
                          <>
                            <Check className="h-3.5 w-3.5" /> In Queue
                          </>
                        ) : isAdded ? (
                          <>
                            <Check className="h-3.5 w-3.5" /> Added
                          </>
                        ) : (
                          <>
                            <Plus className="h-3.5 w-3.5" /> Queue
                          </>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </div>
      )}
    </div>
  );
}
