"use client";

import { useEffect, useRef, useState } from "react";
import { Plus } from "lucide-react";

export interface FloatingReactionItem {
  id: string;
  emoji: string;
  nickname: string;
  offsetPct: number;
}

const PRIMARY_EMOJIS: Array<{ emoji: string; label: string }> = [
  { emoji: "🔥", label: "Banger" },
  { emoji: "❤️", label: "Love it" },
  { emoji: "🎶", label: "Vibe" },
  { emoji: "🕺", label: "Dance" },
  { emoji: "👏", label: "Respect" },
  { emoji: "😭", label: "In my feels" },
  { emoji: "🤯", label: "Mind blown" },
];

const EXTRA_EMOJIS: Array<{ emoji: string; label: string }> = [
  { emoji: "🎸", label: "Rock on" },
  { emoji: "🎤", label: "Sing along" },
  { emoji: "🎧", label: "Chill" },
  { emoji: "✨", label: "Magic" },
  { emoji: "🥳", label: "Party" },
  { emoji: "🫶", label: "Heart hands" },
  { emoji: "🤘", label: "Metal" },
  { emoji: "💯", label: "100%" },
  { emoji: "😂", label: "LOL" },
  { emoji: "🍻", label: "Cheers" },
  { emoji: "☕", label: "Café vibe" },
  { emoji: "😴", label: "Sleepy" },
];

export function ReactionBar({ onSend }: { onSend: (emoji: string) => void }) {
  const [showMore, setShowMore] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!showMore) return;
    const onPointerDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setShowMore(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setShowMore(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [showMore]);

  return (
    <div ref={wrapRef} className="relative inline-flex items-center">
      <div className="inline-flex items-center gap-0.5 rounded-full bg-zinc-950/70 px-1.5 py-0.5 ring-1 ring-zinc-800/80">
        {PRIMARY_EMOJIS.map(({ emoji, label }) => (
          <button
            key={emoji}
            type="button"
            onClick={() => onSend(emoji)}
            className="flex h-7 w-7 items-center justify-center rounded-full text-sm transition hover:scale-125 hover:bg-zinc-800 active:scale-95"
            title={label}
            aria-label={`Send ${label} reaction`}
          >
            {emoji}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setShowMore((v) => !v)}
          className={`flex h-7 w-7 items-center justify-center rounded-full text-xs transition ${
            showMore
              ? "bg-violet-600 text-white"
              : "text-zinc-400 hover:bg-zinc-800 hover:text-white"
          }`}
          title="More reactions"
          aria-label="More reactions"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>

      {showMore && (
        <div className="absolute bottom-full left-0 z-40 mb-2 grid w-52 grid-cols-6 gap-1 rounded-2xl border border-zinc-800 bg-zinc-900/95 p-2 shadow-2xl backdrop-blur-md">
          {EXTRA_EMOJIS.map(({ emoji, label }) => (
            <button
              key={emoji}
              type="button"
              onClick={() => {
                onSend(emoji);
                setShowMore(false);
              }}
              className="flex h-7 w-7 items-center justify-center rounded-lg text-base transition hover:scale-125 hover:bg-zinc-800 active:scale-95"
              title={label}
              aria-label={`Send ${label} reaction`}
            >
              {emoji}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function FloatingReactionsOverlay({ items }: { items: FloatingReactionItem[] }) {
  if (items.length === 0) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[60] h-72 overflow-hidden">
      {items.map((item) => (
        <div
          key={item.id}
          style={{ left: `${item.offsetPct}%` }}
          className="animate-float-up absolute bottom-4 flex -translate-x-1/2 flex-col items-center"
        >
          <span className="text-3xl drop-shadow-md">{item.emoji}</span>
          <span className="mt-0.5 rounded-full bg-zinc-950/80 px-2 py-0.5 text-[10px] font-medium text-zinc-200 ring-1 ring-zinc-800">
            {item.nickname}
          </span>
        </div>
      ))}
    </div>
  );
}
