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
    <div className="inline-flex flex-col gap-1">
      <div className="inline-flex items-center gap-1 rounded-full bg-zinc-950/70 p-0.5 ring-1 ring-zinc-800/80">
        <button
          type="button"
          onClick={() => onVote("keep")}
          className={`flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
            myChoice === "keep"
              ? "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40"
              : "text-zinc-400 hover:bg-zinc-800/80 hover:text-zinc-200"
          }`}
          title="Vote to keep playing this track"
        >
          <Flame className="h-3 w-3" />
          <span>Keep</span>
          {keepCount > 0 && <span className="font-mono text-[10px] opacity-80">{keepCount}</span>}
        </button>
        <button
          type="button"
          onClick={() => onVote("skip")}
          className={`flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
            myChoice === "skip"
              ? "bg-rose-500/20 text-rose-300 ring-1 ring-rose-500/40"
              : "text-zinc-400 hover:bg-zinc-800/80 hover:text-zinc-200"
          }`}
          title={`Vote to skip (${netSkips}/${requiredNetSkips} net skips needed)`}
        >
          <SkipForward className="h-3 w-3" />
          <span>Skip</span>
          <span className="font-mono text-[10px] opacity-80">
            {netSkips}/{requiredNetSkips}
          </span>
        </button>
      </div>

      {netSkips > 0 && (
        <div className="h-1 w-full overflow-hidden rounded-full bg-zinc-800">
          <div
            className="h-full rounded-full bg-gradient-to-r from-amber-500 to-rose-500 transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      )}
    </div>
  );
}
