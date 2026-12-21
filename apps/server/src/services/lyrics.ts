import type { LyricsResult, SyncedLyricLine } from "@vibequeue/shared";

interface CacheEntry {
  value: LyricsResult;
  expiresAt: number;
}

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_CACHE = 400;
const lyricsCache = new Map<string, CacheEntry>();

interface LrcLibItem {
  trackName?: string;
  artistName?: string;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
}

/**
 * Strips common YouTube video suffixes like "(Official Video)", "[Lyrics]", "HD", etc.
 */
export function cleanTrackQuery(rawTitle: string): string {
  return rawTitle
    .replace(
      /[\(\[][^\)\]]*(?:official|lyric|remaster|audio|hd|4k|hq|visualizer|mv|live)[^\)\]]*[\)\]]/gi,
      ""
    )
    .replace(/\b(?:ft\.|feat\.|featuring)\b.*/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/**
 * Parses LRC format ("[01:23.45] Some lyric line") into sorted SyncedLyricLine[].
 */
export function parseLrc(lrc: string): SyncedLyricLine[] {
  const lines: SyncedLyricLine[] = [];
  const regex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;

  for (const rawLine of lrc.split(/\r?\n/)) {
    const timestamps: number[] = [];
    let match: RegExpExecArray | null;
    regex.lastIndex = 0;
    while ((match = regex.exec(rawLine)) !== null) {
      const mins = Number(match[1]);
      const secs = Number(match[2]);
      const fracStr = match[3] ?? "0";
      const frac = Number(fracStr) / Math.pow(10, fracStr.length);
      timestamps.push(mins * 60 + secs + frac);
    }
    const text = rawLine.replace(regex, "").trim();
    if (!text) continue;
    for (const timeSec of timestamps) {
      lines.push({ timeSec, text });
    }
  }

  return lines.sort((a, b) => a.timeSec - b.timeSec);
}

export async function fetchLyrics(title: string, channelName?: string): Promise<LyricsResult> {
  const cleaned = cleanTrackQuery(title);
  if (!cleaned) return { found: false };

  const query =
    !cleaned.includes("-") && channelName
      ? `${channelName.replace(/\s*-\s*Topic$/i, "").trim()} ${cleaned}`
      : cleaned;

  const cacheKey = query.toLowerCase();
  const cached = lyricsCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.value;
  }

  try {
    const url = `https://lrclib.net/api/search?q=${encodeURIComponent(query)}`;
    const res = await fetch(url, {
      headers: { "User-Agent": "VibeQueue/1.0" },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return { found: false };

    const items = (await res.json()) as LrcLibItem[];
    if (!Array.isArray(items) || items.length === 0) {
      cacheResult(cacheKey, { found: false });
      return { found: false };
    }

    // Prefer a match with synced lyrics; otherwise fall back to plain lyrics
    const best =
      items.find((i) => i.syncedLyrics && i.syncedLyrics.trim().length > 0) ??
      items.find((i) => i.plainLyrics && i.plainLyrics.trim().length > 0);

    if (!best) {
      cacheResult(cacheKey, { found: false });
      return { found: false };
    }

    const syncedLines = best.syncedLyrics ? parseLrc(best.syncedLyrics) : undefined;
    const result: LyricsResult = {
      found: true,
      trackName: best.trackName,
      artistName: best.artistName,
      syncedLines: syncedLines && syncedLines.length > 0 ? syncedLines : undefined,
      plainLyrics: best.plainLyrics ?? undefined,
    };

    cacheResult(cacheKey, result);
    return result;
  } catch {
    return { found: false };
  }
}

function cacheResult(key: string, value: LyricsResult): void {
  if (lyricsCache.size >= MAX_CACHE) {
    const oldest = lyricsCache.keys().next().value;
    if (oldest !== undefined) lyricsCache.delete(oldest);
  }
  lyricsCache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
}
