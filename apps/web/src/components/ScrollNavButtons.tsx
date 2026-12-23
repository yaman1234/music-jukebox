"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";

export function ScrollNavButtons() {
  const [visible, setVisible] = useState(false);
  const [canScrollUp, setCanScrollUp] = useState(false);
  const [canScrollDown, setCanScrollDown] = useState(false);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rafRef = useRef<number | null>(null);
  const hoveringRef = useRef(false);

  useEffect(() => {
    const updateScrollState = () => {
      if (rafRef.current !== null) return;
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        const scrollTop = window.scrollY;
        const docHeight = document.documentElement.scrollHeight;
        const winHeight = window.innerHeight;
        const scrollable = docHeight > winHeight + 160;

        if (!scrollable) {
          setVisible((prev) => (prev ? false : prev));
          return;
        }

        const up = scrollTop > 120;
        const down = scrollTop + winHeight < docHeight - 120;
        const nextVisible = up || down;
        setCanScrollUp((prev) => (prev === up ? prev : up));
        setCanScrollDown((prev) => (prev === down ? prev : down));
        setVisible((prev) => (prev === nextVisible ? prev : nextVisible));

        if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
        hideTimerRef.current = setTimeout(() => {
          if (!hoveringRef.current) {
            setVisible(false);
          }
        }, 2200);
      });
    };

    window.addEventListener("scroll", updateScrollState, { passive: true });
    return () => {
      window.removeEventListener("scroll", updateScrollState);
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    };
  }, []);

  if (!visible || (!canScrollUp && !canScrollDown)) return null;

  return (
    <div
      onMouseEnter={() => {
        hoveringRef.current = true;
        if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
      }}
      onMouseLeave={() => {
        hoveringRef.current = false;
        hideTimerRef.current = setTimeout(() => setVisible(false), 1500);
      }}
      className="fixed bottom-5 right-4 z-40 flex flex-col gap-2"
    >
      {canScrollUp && (
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          className="flex h-10 w-10 items-center justify-center rounded-full border border-zinc-700/80 bg-zinc-900/90 text-zinc-200 shadow-lg backdrop-blur-md transition hover:border-violet-500 hover:bg-violet-600 hover:text-white"
          title="Scroll to top"
          aria-label="Scroll to top"
        >
          <ChevronUp className="h-5 w-5" />
        </button>
      )}
      {canScrollDown && (
        <button
          type="button"
          onClick={() =>
            window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "smooth" })
          }
          className="flex h-10 w-10 items-center justify-center rounded-full border border-zinc-700/80 bg-zinc-900/90 text-zinc-200 shadow-lg backdrop-blur-md transition hover:border-violet-500 hover:bg-violet-600 hover:text-white"
          title="Scroll to bottom"
          aria-label="Scroll to bottom"
        >
          <ChevronDown className="h-5 w-5" />
        </button>
      )}
    </div>
  );
}
