import type { SkipSegment } from "@vibequeue/shared";

interface CacheEntry {
  segments: SkipSegment[];
  expiresAt: number;
}

const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const MAX_CACHE_SIZE = 500;
const segmentCache = new Map<string, CacheEntry>();

interface SponsorBlockApiSegment {
  segment: [number, number];
  category: string;
}

/**
 * Fetches non-music intro/outro/off-topic segments for a YouTube video from the public SponsorBlock API.
 * Never throws: returns [] on 404, timeout, or network error so queuing is never blocked.
 */
export async function fetchSkipSegments(videoId: string): Promise<SkipSegment[]> {
  const cached = segmentCache.get(videoId);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.segments;
  }

  try {
    const categories = encodeURIComponent(JSON.stringify(["music_offtopic", "intro", "outro"]));
    const url = `https://sponsor.ajay.app/api/skipSegments?videoID=${encodeURIComponent(videoId)}&categories=${categories}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(3000) });

    if (res.status === 404) {
      cacheSegments(videoId, []);
      return [];
    }

    if (!res.ok) {
      return [];
    }

    const data = (await res.json()) as SponsorBlockApiSegment[];
    const segments: SkipSegment[] = (Array.isArray(data) ? data : [])
      .filter(
        (item) =>
          Array.isArray(item.segment) &&
          item.segment.length === 2 &&
          Number.isFinite(item.segment[0]) &&
          Number.isFinite(item.segment[1]) &&
          item.segment[1] > item.segment[0] + 0.5
      )
      .map((item) => ({
        start: item.segment[0],
        end: item.segment[1],
        category: item.category ?? "music_offtopic",
      }))
      .sort((a, b) => a.start - b.start);

    cacheSegments(videoId, segments);
    return segments;
  } catch {
    return [];
  }
}

function cacheSegments(videoId: string, segments: SkipSegment[]): void {
  if (segmentCache.size >= MAX_CACHE_SIZE) {
    const oldest = segmentCache.keys().next().value;
    if (oldest !== undefined) segmentCache.delete(oldest);
  }
  segmentCache.set(videoId, { segments, expiresAt: Date.now() + CACHE_TTL_MS });
}
