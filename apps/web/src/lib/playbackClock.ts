"use client";

import { useSyncExternalStore } from "react";

export interface PlaybackClock {
  getTime: () => number;
  setTime: (sec: number) => void;
  subscribe: (listener: () => void) => () => void;
}

/**
 * Lightweight external store for high-frequency playback timestamps.
 * Lets progress bars and synced lyrics subscribe directly without forcing
 * the entire RoomPage tree to re-render 4 times per second.
 */
export function createPlaybackClock(initialSec = 0): PlaybackClock {
  let currentSec = initialSec;
  const listeners = new Set<() => void>();

  return {
    getTime: () => currentSec,
    setTime: (sec: number) => {
      // Round to 0.1s to avoid redundant notifications on identical frames
      const rounded = Math.round(sec * 10) / 10;
      if (rounded === currentSec) return;
      currentSec = rounded;
      if (listeners.size === 0) return;
      for (const listener of listeners) {
        listener();
      }
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export function usePlaybackTime(clock?: PlaybackClock, fallbackSec = 0): number {
  return useSyncExternalStore(
    clock ? clock.subscribe : () => () => {},
    clock ? clock.getTime : () => fallbackSec,
    () => fallbackSec
  );
}
