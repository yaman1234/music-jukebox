"use client";

import { Flame, SkipForward } from "lucide-react";
import type { SkipVoteState } from "@vibequeue/shared";

interface SkipTugOfWarProps {
  skipState: SkipVoteState;
  myChoice: "skip" | "keep" | null;
  onVote: (choice: "skip" | "keep") => void;
}

export function SkipTugOfWar({ skipState, myChoice, onVote }: SkipTugOfWarProps) {
  const { skipCount, keepCount, requiredNetSkips } = skipState;
  const netSkips = Math.max(0, skipCount - keepCount);
  const progressPct = Math.min(100, (netSkips / Math.max(1, requiredNetSkips)) * 100);

  return (
    <div className="mt-4 rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-medium text-zinc-300">Tug-of-War Skip</span>
        <span className="font-mono text-zinc-400">
          {netSkips} / {requiredNetSkips} net skips ({skipCount} skip · {keepCount} keep)
        </span>
      </div>

      <div className="mb-3 h-2 w-full overflow-hidden rounded-full bg-zinc-800">
        <div
          className="h-full rounded-full bg-gradient-to-r from-amber-500 to-rose-500 transition-all duration-300"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => onVote("keep")}
          className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
            myChoice === "keep"
              ? "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40"
              : "bg-zinc-900 text-zinc-300 ring-1 ring-zinc-800 hover:bg-zinc-800"
          }`}
        >
          <Flame className="h-3.5 w-3.5" /> Keep Playing ({keepCount})
        </button>
        <button
          type="button"
          onClick={() => onVote("skip")}
          className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
            myChoice === "skip"
              ? "bg-rose-500/20 text-rose-300 ring-1 ring-rose-500/40"
              : "bg-zinc-900 text-zinc-300 ring-1 ring-zinc-800 hover:bg-zinc-800"
          }`}
        >
          <SkipForward className="h-3.5 w-3.5" /> Vote Skip ({skipCount})
        </button>
      </div>
    </div>
  );
}
