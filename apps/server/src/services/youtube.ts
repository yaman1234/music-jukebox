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

  const apiKey = getApiKey();
  if (!apiKey) {
    return {
      results: [],
      apiKeyConfigured: false,
      cached: false,
      error: "YouTube search requires YOUTUBE_API_KEY in apps/server/.env. You can still paste any YouTube URL directly.",
    };
  }

  const cached = searchCache.get(normalized);
  if (cached) {
    return { results: cached, apiKeyConfigured: true, cached: true };
  }

  try {
    const searchParams = new URLSearchParams({
      part: "snippet",
      type: "video",
      videoEmbeddable: "true",
      maxResults: "15",
      q: query.trim(),
      key: apiKey,
    });
    const res = await fetch(`https://www.googleapis.com/youtube/v3/search?${searchParams.toString()}`);
    if (!res.ok) {
      return {
        results: [],
        apiKeyConfigured: true,
        cached: false,
        error: `YouTube API returned status ${res.status}`,
      };
    }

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
  } catch (err) {
    return {
      results: [],
      apiKeyConfigured: true,
      cached: false,
      error: err instanceof Error ? err.message : "Search request failed",
    };
  }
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
