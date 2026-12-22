"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Mic2 } from "lucide-react";
import type { LyricsResult } from "@vibequeue/shared";

const SERVER_URL = process.env.NEXT_PUBLIC_SERVER_URL ?? "http://localhost:4000";

interface LyricsPanelProps {
  title: string;
  channelName: string;
  elapsedSec: number;
  variant?: "room" | "sidebar" | "tv";
}

export function LyricsPanel({
  title,
  channelName,
  elapsedSec,
  variant = "room",
}: LyricsPanelProps) {
  const [lyrics, setLyrics] = useState<LyricsResult | null>(null);
  const [loading, setLoading] = useState(true);
  const scrollBoxRef = useRef<HTMLDivElement | null>(null);
  const activeLineRef = useRef<HTMLParagraphElement | null>(null);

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
      if (lines[i].timeSec <= elapsedSec + 0.35) {
        idx = i;
      } else {
        break;
      }
    }
    return idx;
  }, [lyrics, elapsedSec]);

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

  return (
    <div
      className={
        isTv
          ? "flex h-full max-h-[44vh] flex-col rounded-2xl border border-violet-500/30 bg-zinc-950/85 p-5 backdrop-blur-md"
          : isSidebar
            ? "flex flex-col rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4"
            : "mt-4 rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-4"
      }
    >
      <div className="mb-3 flex items-center justify-between gap-2 border-b border-zinc-800/80 pb-2.5">
        <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-violet-400">
          <Mic2 className="h-3.5 w-3.5" />
          {lyrics?.syncedLines ? "Synced Karaoke Lyrics" : "Lyrics"}
        </span>
        {lyrics?.artistName && (
          <span className="truncate text-xs text-zinc-500">
            {lyrics.artistName} — {lyrics.trackName}
          </span>
        )}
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
                className={`rounded-lg px-2.5 py-1 transition-colors duration-200 ${
                  isTv
                    ? isActive
                      ? "bg-violet-500/20 text-xl font-bold text-white"
                      : isPast
                        ? "text-xl text-zinc-600"
                        : "text-xl text-zinc-400"
                    : isSidebar
                      ? isActive
                        ? "bg-violet-500/15 text-sm font-semibold text-violet-200"
                        : isPast
                          ? "text-sm text-zinc-600"
                          : "text-sm text-zinc-400"
                      : isActive
                        ? "bg-violet-500/15 text-xs font-semibold text-violet-300"
                        : isPast
                          ? "text-xs text-zinc-600"
                          : "text-xs text-zinc-400"
                }`}
              >
                {line.text}
              </p>
            );
          })}
        </div>
      ) : (
        <pre
          className={`overflow-y-auto whitespace-pre-wrap font-sans leading-relaxed text-zinc-300 ${
            isTv ? "min-h-0 flex-1 text-center text-base" : isSidebar ? "max-h-[340px] text-sm" : "max-h-52 text-xs"
          }`}
        >
          {lyrics.plainLyrics}
        </pre>
      )}
    </div>
  );
}
