"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Maximize2, Mic2, Minimize2, Minus, Plus } from "lucide-react";
import type { LyricsResult } from "@vibequeue/shared";
import { usePlaybackTime, type PlaybackClock } from "@/lib/playbackClock";

const SERVER_URL = process.env.NEXT_PUBLIC_SERVER_URL ?? "http://localhost:4000";

const TV_FONT_SIZES = [
  "text-base sm:text-lg",
  "text-lg sm:text-xl",
  "text-lg sm:text-2xl lg:text-3xl",
  "text-2xl sm:text-3xl lg:text-4xl",
  "text-3xl sm:text-4xl lg:text-5xl",
  "text-4xl sm:text-5xl lg:text-6xl",
];

const ROOM_FONT_SIZES = [
  "text-xs",
  "text-sm",
  "text-base",
  "text-lg",
  "text-xl",
  "text-2xl",
];

interface LyricsPanelProps {
  title: string;
  channelName: string;
  elapsedSec?: number;
  timeClock?: PlaybackClock;
  variant?: "room" | "sidebar" | "tv";
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
}

export function LyricsPanel({
  title,
  channelName,
  elapsedSec = 0,
  timeClock,
  variant = "room",
  isFullscreen = false,
  onToggleFullscreen,
}: LyricsPanelProps) {
  const liveElapsedSec = usePlaybackTime(timeClock, elapsedSec);
  const [lyrics, setLyrics] = useState<LyricsResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [sizeStep, setSizeStep] = useState<number>(variant === "tv" ? 2 : 1);
  const scrollBoxRef = useRef<HTMLDivElement | null>(null);
  const activeLineRef = useRef<HTMLParagraphElement | null>(null);

  useEffect(() => {
    const key = variant === "tv" ? "vq_lyrics_size_tv" : "vq_lyrics_size_room";
    const saved = localStorage.getItem(key);
    if (saved !== null) {
      const parsed = Number(saved);
      if (Number.isInteger(parsed) && parsed >= 0 && parsed < TV_FONT_SIZES.length) {
        setSizeStep(parsed);
      }
    }
  }, [variant]);

  const adjustSize = (delta: number) => {
    setSizeStep((prev) => {
      const next = Math.min(TV_FONT_SIZES.length - 1, Math.max(0, prev + delta));
      const key = variant === "tv" ? "vq_lyrics_size_tv" : "vq_lyrics_size_room";
      localStorage.setItem(key, String(next));
      return next;
    });
  };

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLyrics(null);

    const params = new URLSearchParams({ title, channel: channelName });
    fetch(`${SERVER_URL}/api/lyrics?${params.toString()}`)
      .then((res) => (res.ok ? res.json() : { found: false }))
      .then((data: LyricsResult) => {
        if (!cancelled) setLyrics(data);
      })
      .catch(() => {
        if (!cancelled) setLyrics({ found: false });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [title, channelName]);

  const activeIdx = useMemo(() => {
    const lines = lyrics?.syncedLines;
    if (!lines || lines.length === 0) return -1;
    let idx = -1;
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].timeSec <= liveElapsedSec + 0.35) {
        idx = i;
      } else {
        break;
      }
    }
    return idx;
  }, [lyrics, liveElapsedSec]);

  useEffect(() => {
    const container = scrollBoxRef.current;
    const line = activeLineRef.current;
    if (!container || !line) return;
    const containerRect = container.getBoundingClientRect();
    const lineRect = line.getBoundingClientRect();
    const targetTop =
      container.scrollTop +
      (lineRect.top - containerRect.top) -
      container.clientHeight / 2 +
      lineRect.height / 2;
    container.scrollTo({ top: Math.max(0, targetTop), behavior: "smooth" });
  }, [activeIdx]);

  const isTv = variant === "tv";
  const isSidebar = variant === "sidebar";
  const effectiveStep = isTv && isFullscreen ? Math.min(TV_FONT_SIZES.length - 1, sizeStep + 1) : sizeStep;
  const fontSizeClass = isTv ? TV_FONT_SIZES[effectiveStep] : ROOM_FONT_SIZES[sizeStep];

  return (
    <div
      className={
        isTv
          ? "flex h-full min-h-0 flex-col rounded-2xl border border-violet-500/30 bg-zinc-950/80 p-3 sm:p-4 lg:p-5 backdrop-blur-md"
          : isSidebar
            ? "flex flex-col rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4"
            : "mt-4 rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-4"
      }
    >
      <div className="mb-2 flex shrink-0 items-center justify-between gap-2 border-b border-zinc-800/80 pb-2 sm:mb-3 sm:pb-2.5">
        <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-violet-400">
          <Mic2 className="h-3.5 w-3.5" />
          {lyrics?.syncedLines ? "Synced Karaoke Lyrics" : "Lyrics"}
        </span>
        <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
          {lyrics?.artistName && (
            <span className="hidden truncate text-xs text-zinc-500 sm:inline">
              {lyrics.artistName} — {lyrics.trackName}
            </span>
          )}
          <div className="flex shrink-0 items-center gap-0.5 rounded-lg bg-zinc-900 p-0.5 ring-1 ring-zinc-700/80">
            <button
              type="button"
              onClick={() => adjustSize(-1)}
              disabled={sizeStep <= 0}
              className="flex h-6 w-6 items-center justify-center rounded-md text-zinc-300 transition hover:bg-zinc-800 hover:text-white disabled:opacity-35"
              title="Decrease lyrics text size"
              aria-label="Decrease lyrics text size"
            >
              <Minus className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => adjustSize(1)}
              disabled={sizeStep >= TV_FONT_SIZES.length - 1}
              className="flex h-6 w-6 items-center justify-center rounded-md text-zinc-300 transition hover:bg-zinc-800 hover:text-white disabled:opacity-35"
              title="Increase lyrics text size"
              aria-label="Increase lyrics text size"
            >
              <Plus className="h-3 w-3" />
            </button>
          </div>
          {onToggleFullscreen && (
            <button
              type="button"
              onClick={onToggleFullscreen}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-zinc-900 text-zinc-300 ring-1 ring-zinc-700/80 transition hover:bg-violet-600 hover:text-white"
              title={isFullscreen ? "Exit fullscreen lyrics" : "Fullscreen lyrics"}
              aria-label={isFullscreen ? "Exit fullscreen lyrics" : "Fullscreen lyrics"}
            >
              {isFullscreen ? (
                <Minimize2 className="h-3.5 w-3.5" />
              ) : (
                <Maximize2 className="h-3.5 w-3.5" />
              )}
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 py-8 text-xs text-zinc-400">
          <Loader2 className="h-4 w-4 animate-spin" /> Searching LRCLIB for lyrics...
        </div>
      ) : !lyrics?.found ? (
        <div className="py-10 text-center text-xs text-zinc-500">
          No lyrics found for this track.
        </div>
      ) : lyrics.syncedLines ? (
        <div
          ref={scrollBoxRef}
          className={`relative space-y-2.5 overflow-y-auto pr-2 ${
            isTv ? "min-h-0 flex-1 py-16 text-center" : isSidebar ? "max-h-[340px] py-28" : "max-h-52 py-16"
          }`}
        >
          {lyrics.syncedLines.map((line, i) => {
            const isActive = i === activeIdx;
            const isPast = i < activeIdx;
            return (
              <p
                key={`${line.timeSec}-${i}`}
                ref={isActive ? activeLineRef : undefined}
                className={`rounded-lg px-2.5 py-1 leading-snug transition-colors duration-200 ${fontSizeClass} ${
                  isTv
                    ? isActive
                      ? "bg-violet-500/25 font-bold text-white"
                      : isPast
                        ? "text-zinc-600"
                        : "text-zinc-400"
                    : isSidebar
                      ? isActive
                        ? "bg-violet-500/15 font-semibold text-violet-200"
                        : isPast
                          ? "text-zinc-600"
                          : "text-zinc-400"
                      : isActive
                        ? "bg-violet-500/15 font-semibold text-violet-300"
                        : isPast
                          ? "text-zinc-600"
                          : "text-zinc-400"
                }`}
              >
                {line.text}
              </p>
            );
          })}
        </div>
      ) : (
        <pre
          className={`overflow-y-auto whitespace-pre-wrap font-sans leading-relaxed text-zinc-300 ${fontSizeClass} ${
            isTv ? "min-h-0 flex-1 text-center" : isSidebar ? "max-h-[340px]" : "max-h-52"
          }`}
        >
          {lyrics.plainLyrics}
        </pre>
      )}
    </div>
  );
}
