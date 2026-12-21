"use client";

export interface FloatingReactionItem {
  id: string;
  emoji: string;
  nickname: string;
  offsetPct: number;
}

const REACTION_EMOJIS = ["🔥", "🎵", "💃", "🙌", "❤️", "😂"];

export function ReactionBar({ onSend }: { onSend: (emoji: string) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {REACTION_EMOJIS.map((emoji) => (
        <button
          key={emoji}
          type="button"
          onClick={() => onSend(emoji)}
          className="rounded-full bg-zinc-900 px-2.5 py-1 text-base ring-1 ring-zinc-800 transition hover:scale-110 hover:bg-zinc-800 active:scale-95"
          title={`Send ${emoji}`}
        >
          {emoji}
        </button>
      ))}
    </div>
  );
}

export function FloatingReactionsOverlay({ items }: { items: FloatingReactionItem[] }) {
  if (items.length === 0) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 h-72 overflow-hidden">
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
