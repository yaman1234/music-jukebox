import type { QueueItem } from "./types.js";

const VIDEO_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;

/**
 * Extracts an 11-character YouTube video ID from a URL or raw ID.
 */
export function extractYouTubeVideoId(input: string): string | null {
  const trimmed = input.trim();
  if (VIDEO_ID_REGEX.test(trimmed)) {
    return trimmed;
  }

  try {
    const url = new URL(trimmed);
    const host = url.hostname.replace(/^www\./, "").toLowerCase();

    if (host === "youtu.be") {
      const id = url.pathname.slice(1).split("/")[0];
      return VIDEO_ID_REGEX.test(id) ? id : null;
    }

    if (host === "youtube.com" || host === "m.youtube.com" || host === "music.youtube.com") {
      const v = url.searchParams.get("v");
      if (v && VIDEO_ID_REGEX.test(v)) return v;

      const pathParts = url.pathname.split("/").filter(Boolean);
      if ((pathParts[0] === "embed" || pathParts[0] === "shorts") && pathParts[1]) {
        return VIDEO_ID_REGEX.test(pathParts[1]) ? pathParts[1] : null;
      }
    }
  } catch {
    return null;
  }

  return null;
}

/**
 * Extracts a YouTube playlist ID from a URL (list=... query parameter).
 */
export function extractYouTubePlaylistId(input: string): string | null {
  try {
    const url = new URL(input.trim());
    const list = url.searchParams.get("list");
    return list && list.length >= 10 ? list : null;
  } catch {
    return null;
  }
}

/**
 * Deterministic queue sort:
 * 1. Pinned song first (Host/Co-Host pin to #2)
 * 2. Highest netVotes first
 * 3. Earlier addedAt first (tie-breaker)
 */
export function sortQueue(items: QueueItem[]): QueueItem[] {
  return [...items].sort((a, b) => {
    if (Boolean(a.isPinned) !== Boolean(b.isPinned)) {
      return a.isPinned ? -1 : 1;
    }
    if (b.netVotes !== a.netVotes) {
      return b.netVotes - a.netVotes;
    }
    return new Date(a.addedAt).getTime() - new Date(b.addedAt).getTime();
  });
}

export function getYouTubeThumbnail(videoId: string): string {
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}

/**
 * Builds an anonymous YouTube temporary playlist URL (no OAuth/sign-in needed).
 * YouTube supports up to 50 video IDs in watch_videos.
 */
export function buildYouTubePlaylistUrl(videoIds: string[]): string | null {
  const unique = [...new Set(videoIds.filter((id) => VIDEO_ID_REGEX.test(id)))].slice(0, 50);
  if (unique.length === 0) return null;
  return `https://www.youtube.com/watch_videos?video_ids=${unique.join(",")}`;
}

export function formatDuration(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return "0:00";
  const secs = Math.floor(totalSeconds);
  const hours = Math.floor(secs / 3600);
  const minutes = Math.floor((secs % 3600) / 60);
  const seconds = secs % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${minutes}:${pad(seconds)}`;
}
