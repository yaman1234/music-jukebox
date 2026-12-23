"use client";

import { useEffect, useMemo, useState } from "react";
import type { LyricsResult } from "@vibequeue/shared";
import { usePlaybackTime, type PlaybackClock } from "@/lib/playbackClock";

const SERVER_URL = process.env.NEXT_PUBLIC_SERVER_URL ?? "http://localhost:4000";

interface CinemaLyricsOverlayProps {
  title: string;
  channelName: string;
  elapsedSec?: number;
  timeClock?: PlaybackClock;
}

/**
 * Floating 2-line karaoke subtitle bar for Cinema Mode (current synced line + next line preview).
 * Renders nothing if the track has no synced lyrics so the video stays uncluttered.
 */
export function CinemaLyricsOverlay({
  title,
  channelName,
  elapsedSec = 0,
  timeClock,
}: CinemaLyricsOverlayProps) {
  const liveElapsedSec = usePlaybackTime(timeClock, elapsedSec);
  const [lyrics, setLyrics] = useState<LyricsResult | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLyrics(null);

    const params = new URLSearchParams({ title, channel: channelName });
    fetch(`${SERVER_URL}/api/lyrics?${params.toString()}`)
      .then((res) => (res.ok ? res.json() : { found: false }))
      .then((data: LyricsResult) => {
        if (!cancelled) setLyrics(data);
      })
      .catch(() => {
        if (!cancelled) setLyrics({ found: false });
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

  const lines = lyrics?.syncedLines;
  if (!lines || lines.length === 0 || activeIdx < 0) return null;

  const currentLine = lines[activeIdx]?.text;
  const nextLine = lines[activeIdx + 1]?.text;
  if (!currentLine) return null;

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-12 z-20 flex justify-center px-4 sm:bottom-14">
      <div className="max-w-3xl rounded-2xl border border-white/10 bg-black/70 px-5 py-2.5 text-center shadow-2xl backdrop-blur-md">
        <p className="text-base font-bold leading-snug text-white drop-shadow sm:text-2xl lg:text-3xl">
          {currentLine}
        </p>
        {nextLine && (
          <p className="mt-1 truncate text-xs font-medium text-zinc-300/80 sm:text-sm lg:text-base">
            {nextLine}
          </p>
        )}
      </div>
    </div>
  );
}
