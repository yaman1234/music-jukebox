"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, Copy, Crown, Download, Flame, Music2, Sparkles } from "lucide-react";
import { formatDuration, type WrappedSummary } from "@vibequeue/shared";

interface PartyWrappedModalProps {
  wrapped: WrappedSummary;
}

export function PartyWrappedModal({ wrapped }: PartyWrappedModalProps) {
  const [copied, setCopied] = useState(false);

  async function handleCopyTracklist() {
    const lines = wrapped.playedTracks.map(
      (t, i) => `${i + 1}. ${t.title} — https://www.youtube.com/watch?v=${t.youtubeVideoId} (added by ${t.addedBy})`
    );
    const text = `VibeQueue Party Wrapped — ${wrapped.roomName} (${wrapped.roomCode})\n\n${lines.join("\n")}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard errors
    }
  }

  function handleDownloadJson() {
    const blob = new Blob([JSON.stringify(wrapped, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `vibequeue-${wrapped.roomCode.toLowerCase()}-wrapped.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/80 p-4 backdrop-blur-sm">
      <div className="my-auto w-full max-w-lg rounded-3xl border border-violet-500/30 bg-gradient-to-b from-zinc-900 to-zinc-950 p-6 shadow-2xl">
        <div className="text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-violet-600/20 text-violet-400 ring-1 ring-violet-500/40">
            <Sparkles className="h-6 w-6" />
          </div>
          <p className="text-xs font-semibold uppercase tracking-widest text-violet-400">
            Party Wrapped
          </p>
          <h2 className="mt-1 text-2xl font-bold">{wrapped.roomName}</h2>
          <p className="mt-1 text-xs text-zinc-400">
            {wrapped.totalSongsPlayed} {wrapped.totalSongsPlayed === 1 ? "song" : "songs"} played
            {wrapped.totalDurationSec > 0 ? ` · ${formatDuration(wrapped.totalDurationSec)} total` : ""}
          </p>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <div className="rounded-2xl border border-amber-500/20 bg-amber-500/5 p-4">
            <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-amber-400">
              <Crown className="h-3.5 w-3.5" /> Top DJ
            </p>
            {wrapped.topDj ? (
              <>
                <p className="mt-1.5 truncate text-base font-bold text-zinc-100">
                  {wrapped.topDj.nickname}
                </p>
                <p className="text-xs text-zinc-400">{wrapped.topDj.karmaScore} DJ Karma</p>
              </>
            ) : (
              <p className="mt-1.5 text-xs text-zinc-500">No DJ stats yet</p>
            )}
          </div>

          <div className="rounded-2xl border border-emerald-500/20 bg-emerald-500/5 p-4">
            <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-emerald-400">
              <Flame className="h-3.5 w-3.5" /> Crowd Favorite
            </p>
            {wrapped.crowdFavorite ? (
              <>
                <p className="mt-1.5 truncate text-sm font-bold text-zinc-100">
                  {wrapped.crowdFavorite.title}
                </p>
                <p className="text-xs text-zinc-400">
                  {wrapped.crowdFavorite.netVotes} net votes
                </p>
              </>
            ) : (
              <p className="mt-1.5 text-xs text-zinc-500">No songs played</p>
            )}
          </div>
        </div>

        {wrapped.playedTracks.length > 0 && (
          <div className="mt-5">
            <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-400">
              <Music2 className="h-3.5 w-3.5" /> Played Tracklist ({wrapped.playedTracks.length})
            </p>
            <ul className="max-h-48 space-y-1.5 overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-950/70 p-3 text-xs">
              {wrapped.playedTracks.map((track, idx) => (
                <li key={`${track.youtubeVideoId}-${idx}`} className="flex items-center justify-between gap-2">
                  <a
                    href={`https://www.youtube.com/watch?v=${track.youtubeVideoId}`}
                    target="_blank"
                    rel="noreferrer"
                    className="truncate text-zinc-200 hover:text-violet-400 hover:underline"
                  >
                    {idx + 1}. {track.title}
                  </a>
                  <span className="shrink-0 text-zinc-500">{track.addedBy}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="mt-6 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleCopyTracklist}
            disabled={wrapped.playedTracks.length === 0}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-violet-600 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-violet-500 disabled:opacity-50"
          >
            {copied ? (
              <>
                <Check className="h-4 w-4" /> Copied!
              </>
            ) : (
              <>
                <Copy className="h-4 w-4" /> Copy Playlist
              </>
            )}
          </button>
          <button
            type="button"
            onClick={handleDownloadJson}
            className="flex items-center justify-center gap-1.5 rounded-xl bg-zinc-800 px-4 py-2.5 text-xs font-semibold text-zinc-200 transition hover:bg-zinc-700"
          >
            <Download className="h-4 w-4" /> JSON
          </button>
          <Link
            href="/"
            className="flex items-center justify-center rounded-xl border border-zinc-700 px-4 py-2.5 text-xs font-semibold text-zinc-300 transition hover:bg-zinc-800"
          >
            Home
          </Link>
        </div>
      </div>
    </div>
  );
}
