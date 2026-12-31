import { getYouTubeThumbnail, type YouTubeSearchResult } from "@vibequeue/shared";

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const SEARCH_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const VIDEO_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const MAX_CACHE_ENTRIES = 500;

class TtlCache<T> {
  private map = new Map<string, CacheEntry<T>>();

  get(key: string): T | undefined {
    const entry = this.map.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      this.map.delete(key);
      return undefined;
    }
    return entry.value;
  }

  set(key: string, value: T, ttlMs: number): void {
    if (this.map.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = this.map.keys().next().value;
      if (oldestKey !== undefined) this.map.delete(oldestKey);
    }
    this.map.set(key, { value, expiresAt: Date.now() + ttlMs });
  }
}

export interface VideoDetails {
  videoId: string;
  title: string;
  channelName: string;
  thumbnailUrl: string;
  durationSec: number;
  embeddable: boolean;
  isLive: boolean;
}

const searchCache = new TtlCache<YouTubeSearchResult[]>();
const videoCache = new TtlCache<VideoDetails>();
let apiQuotaCooldownUntilMs = 0;

function parseDurationText(text: string | undefined): number {
  if (!text) return 0;
  const parts = text.trim().split(":").map(Number);
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

/**
 * Zero-quota fallback search that parses public YouTube search results (`ytInitialData`)
 * when YouTube Data API v3 returns 429/403 (quota exceeded / rate limited) or is unconfigured.
 */
async function searchYouTubeWebFallback(query: string, maxResults = 15): Promise<YouTubeSearchResult[]> {
  try {
    const res = await fetch(
      `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`,
      {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
          "Accept-Language": "en-US,en;q=0.9",
        },
      }
    );
    if (!res.ok) return [];
    const html = await res.text();

    const marker = "var ytInitialData = ";
    const startIdx = html.indexOf(marker);
    if (startIdx === -1) return [];
    const jsonStart = startIdx + marker.length;
    const endIdx = html.indexOf(";</script>", jsonStart);
    if (endIdx === -1) return [];

    const data = JSON.parse(html.slice(jsonStart, endIdx)) as Record<string, unknown>;
    const results: YouTubeSearchResult[] = [];
    const seen = new Set<string>();

    const walk = (node: unknown) => {
      if (!node || typeof node !== "object" || results.length >= maxResults) return;
      if (Array.isArray(node)) {
        for (const item of node) {
          walk(item);
          if (results.length >= maxResults) return;
        }
        return;
      }
      const obj = node as Record<string, unknown>;
      if (obj.videoRenderer && typeof obj.videoRenderer === "object") {
        const vr = obj.videoRenderer as Record<string, unknown>;
        const videoId = typeof vr.videoId === "string" ? vr.videoId : "";
        const lengthObj = vr.lengthText as { simpleText?: string } | undefined;
        // Skip livestreams (no lengthText) and duplicates
        if (videoId && lengthObj?.simpleText && !seen.has(videoId)) {
          seen.add(videoId);
          const titleObj = vr.title as { runs?: Array<{ text?: string }>; simpleText?: string } | undefined;
          const title =
            titleObj?.runs?.map((r) => r.text ?? "").join("") ||
            titleObj?.simpleText ||
            `YouTube Track (${videoId})`;
          const ownerObj = vr.ownerText as { runs?: Array<{ text?: string }> } | undefined;
          const channelName = ownerObj?.runs?.[0]?.text ?? "YouTube";
          const durationSec = parseDurationText(lengthObj.simpleText);
          results.push({
            videoId,
            title,
            channelName,
            thumbnailUrl: getYouTubeThumbnail(videoId),
            durationSec,
          });
        }
        return;
      }
      for (const val of Object.values(obj)) {
        walk(val);
        if (results.length >= maxResults) return;
      }
    };

    walk(data);
    return results;
  } catch {
    return [];
  }
}

/**
 * Parses an ISO 8601 duration string from YouTube Data API (e.g. "PT4M13S") into seconds.
 */
export function parseIso8601Duration(iso: string | undefined): number {
  if (!iso) return 0;
  const match = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!match) return 0;
  const hours = Number(match[1] ?? 0);
  const minutes = Number(match[2] ?? 0);
  const seconds = Number(match[3] ?? 0);
  return hours * 3600 + minutes * 60 + seconds;
}

function getApiKey(): string | null {
  const key = process.env.YOUTUBE_API_KEY?.trim();
  return key ? key : null;
}

async function fetchYouTubeOEmbed(videoId: string): Promise<VideoDetails | null> {
  try {
    const url = `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = (await res.json()) as { title?: string; author_name?: string };
    return {
      videoId,
      title: data.title ?? `YouTube Track (${videoId})`,
      channelName: data.author_name ?? "YouTube",
      thumbnailUrl: getYouTubeThumbnail(videoId),
      durationSec: 0,
      embeddable: true,
      isLive: false,
    };
  } catch {
    return null;
  }
}

interface YouTubeVideosApiResponse {
  items?: Array<{
    id: string;
    snippet?: {
      title?: string;
      channelTitle?: string;
      liveBroadcastContent?: string;
      thumbnails?: { medium?: { url?: string }; high?: { url?: string } };
    };
    contentDetails?: { duration?: string };
    status?: { embeddable?: boolean };
  }>;
}

interface YouTubeSearchApiResponse {
  items?: Array<{
    id?: { videoId?: string };
  }>;
}

interface YouTubePlaylistItemsResponse {
  items?: Array<{
    contentDetails?: { videoId?: string };
  }>;
}

async function fetchVideosByIds(videoIds: string[], apiKey: string): Promise<VideoDetails[]> {
  if (videoIds.length === 0) return [];
  const params = new URLSearchParams({
    part: "snippet,contentDetails,status",
    id: videoIds.join(","),
    key: apiKey,
  });
  const res = await fetch(`https://www.googleapis.com/youtube/v3/videos?${params.toString()}`);
  if (!res.ok) {
    throw new Error(`YouTube videos API error (${res.status})`);
  }
  const data = (await res.json()) as YouTubeVideosApiResponse;
  const results: VideoDetails[] = [];
  for (const item of data.items ?? []) {
    const details: VideoDetails = {
      videoId: item.id,
      title: item.snippet?.title ?? `YouTube Track (${item.id})`,
      channelName: item.snippet?.channelTitle ?? "YouTube",
      thumbnailUrl:
        item.snippet?.thumbnails?.high?.url ??
        item.snippet?.thumbnails?.medium?.url ??
        getYouTubeThumbnail(item.id),
      durationSec: parseIso8601Duration(item.contentDetails?.duration),
      embeddable: item.status?.embeddable ?? true,
      isLive: (item.snippet?.liveBroadcastContent ?? "none") !== "none",
    };
    videoCache.set(item.id, details, VIDEO_CACHE_TTL_MS);
    results.push(details);
  }
  return results;
}

export async function fetchYouTubeVideoDetails(videoId: string): Promise<VideoDetails | null> {
  const cached = videoCache.get(videoId);
  if (cached) return cached;

  const apiKey = getApiKey();
  if (apiKey) {
    try {
      const list = await fetchVideosByIds([videoId], apiKey);
      if (list[0]) return list[0];
    } catch {
      // Fall back to oEmbed if API quota is exceeded or network fails
    }
  }

  const oembed = await fetchYouTubeOEmbed(videoId);
  if (oembed) {
    videoCache.set(videoId, oembed, VIDEO_CACHE_TTL_MS);
  }
  return oembed;
}

export async function searchYouTube(query: string): Promise<{
  results: YouTubeSearchResult[];
  apiKeyConfigured: boolean;
  cached: boolean;
  error?: string;
}> {
  const normalized = query.trim().toLowerCase();
  if (!normalized) {
    return { results: [], apiKeyConfigured: Boolean(getApiKey()), cached: false };
  }

  const cached = searchCache.get(normalized);
  if (cached) {
    return { results: cached, apiKeyConfigured: true, cached: true };
  }

  const apiKey = getApiKey();
  const canUseApi = Boolean(apiKey) && Date.now() >= apiQuotaCooldownUntilMs;

  if (canUseApi && apiKey) {
    try {
      const searchParams = new URLSearchParams({
        part: "snippet",
        type: "video",
        videoEmbeddable: "true",
        maxResults: "15",
        q: query.trim(),
        key: apiKey,
      });
      const res = await fetch(
        `https://www.googleapis.com/youtube/v3/search?${searchParams.toString()}`
      );
      if (res.ok) {
        const data = (await res.json()) as YouTubeSearchApiResponse;
        const ids = (data.items ?? [])
          .map((item) => item.id?.videoId)
          .filter((id): id is string => Boolean(id));

        const detailsList = await fetchVideosByIds(ids, apiKey);
        const detailsById = new Map(detailsList.map((d) => [d.videoId, d]));

        const results: YouTubeSearchResult[] = [];
        for (const id of ids) {
          const d = detailsById.get(id);
          if (!d || !d.embeddable || d.isLive) continue;
          results.push({
            videoId: d.videoId,
            title: d.title,
            channelName: d.channelName,
            thumbnailUrl: d.thumbnailUrl,
            durationSec: d.durationSec,
          });
        }

        searchCache.set(normalized, results, SEARCH_CACHE_TTL_MS);
        return { results, apiKeyConfigured: true, cached: false };
      }

      if (res.status === 429 || res.status === 403) {
        // Back off from YouTube Data API v3 for 10 minutes and fall back to zero-quota web search
        apiQuotaCooldownUntilMs = Date.now() + 10 * 60 * 1000;
      }
    } catch {
      // Fall through to zero-quota web search fallback
    }
  }

  // Zero-quota fallback search (works on 429/403 quota exhaustion or without an API key)
  const fallbackResults = await searchYouTubeWebFallback(query.trim(), 15);
  if (fallbackResults.length > 0) {
    searchCache.set(normalized, fallbackResults, SEARCH_CACHE_TTL_MS);
    return { results: fallbackResults, apiKeyConfigured: true, cached: false };
  }

  return {
    results: [],
    apiKeyConfigured: Boolean(apiKey),
    cached: false,
    error: "YouTube search is temporarily busy. Try again in a moment or paste a YouTube URL directly.",
  };
}

export async function fetchYouTubePlaylistVideos(
  playlistId: string,
  maxResults = 25
): Promise<{ videos: VideoDetails[]; error?: string }> {
  const apiKey = getApiKey();
  if (!apiKey) {
    return {
      videos: [],
      error: "Playlist import requires YOUTUBE_API_KEY in apps/server/.env.",
    };
  }

  try {
    const params = new URLSearchParams({
      part: "contentDetails",
      playlistId,
      maxResults: String(Math.min(50, Math.max(1, maxResults))),
      key: apiKey,
    });
    const res = await fetch(`https://www.googleapis.com/youtube/v3/playlistItems?${params.toString()}`);
    if (!res.ok) {
      return {
        videos: [],
        error: `Could not load YouTube playlist (status ${res.status}). Make sure the playlist is public or unlisted.`,
      };
    }

    const data = (await res.json()) as YouTubePlaylistItemsResponse;
    const ids = (data.items ?? [])
      .map((item) => item.contentDetails?.videoId)
      .filter((id): id is string => Boolean(id));

    if (ids.length === 0) {
      return { videos: [], error: "No videos found in that playlist." };
    }

    const videos = await fetchVideosByIds(ids, apiKey);
    return { videos };
  } catch (err) {
    return {
      videos: [],
      error: err instanceof Error ? err.message : "Failed to fetch playlist",
    };
  }
}
