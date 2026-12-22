import { ClientType, Innertube } from "youtubei.js";
import { cleanTrackQuery } from "./lyrics.js";

export interface ResolvedAudioStream {
  url: string;
  mimeType: string;
  contentLength?: number;
  source: string;
}

export interface AudioResolveHint {
  title?: string;
  artist?: string;
  durationSec?: number;
}

interface CacheEntry {
  value: ResolvedAudioStream;
  expiresAt: number;
}

const VIDEO_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;
const CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes
const MAX_CACHE = 200;
const REQUEST_TIMEOUT_MS = 4500;

const audioCache = new Map<string, CacheEntry>();

let innertubeIosPromise: Promise<Innertube> | null = null;
let innertubeAndroidPromise: Promise<Innertube> | null = null;

function getInnertube(clientType: ClientType): Promise<Innertube> {
  if (clientType === ClientType.IOS) {
    if (!innertubeIosPromise) {
      innertubeIosPromise = Innertube.create({
        client_type: ClientType.IOS,
        retrieve_player: false,
      }).catch((err) => {
        innertubeIosPromise = null;
        throw err;
      });
    }
    return innertubeIosPromise;
  }
  if (!innertubeAndroidPromise) {
    innertubeAndroidPromise = Innertube.create({
      client_type: ClientType.ANDROID,
      retrieve_player: false,
    }).catch((err) => {
      innertubeAndroidPromise = null;
      throw err;
    });
  }
  return innertubeAndroidPromise;
}

function getCached(videoId: string): ResolvedAudioStream | null {
  const entry = audioCache.get(videoId);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    audioCache.delete(videoId);
    return null;
  }
  return entry.value;
}

function setCached(videoId: string, value: ResolvedAudioStream): void {
  if (audioCache.size >= MAX_CACHE) {
    const oldest = audioCache.keys().next().value;
    if (oldest) audioCache.delete(oldest);
  }
  audioCache.set(videoId, { value, expiresAt: Date.now() + CACHE_TTL_MS });
}

export function invalidateAudioCache(videoId: string): void {
  audioCache.delete(videoId);
}

interface RawAudioCandidate {
  url: string;
  mimeType: string;
  bitrate: number;
  contentLength?: number;
}

function pickBestAudioFormat(candidates: RawAudioCandidate[]): RawAudioCandidate | null {
  const valid = candidates.filter((c) => Boolean(c.url));
  if (valid.length === 0) return null;

  // Prefer audio/mp4 (AAC/m4a) for universal iOS Safari + Android Chrome compatibility
  const mp4 = valid
    .filter((c) => c.mimeType.toLowerCase().includes("mp4"))
    .sort((a, b) => b.bitrate - a.bitrate);
  if (mp4.length > 0) return mp4[0];

  return valid.sort((a, b) => b.bitrate - a.bitrate)[0] ?? null;
}

async function resolveViaInnertube(
  videoId: string,
  clientType: ClientType
): Promise<ResolvedAudioStream | null> {
  try {
    const yt = await getInnertube(clientType);
    const info = await yt.getBasicInfo(videoId);
    const adaptive = info.streaming_data?.adaptive_formats ?? [];

    const candidates: RawAudioCandidate[] = [];
    for (const fmt of adaptive) {
      if (!fmt.has_audio || fmt.has_video) continue;
      let url = fmt.url;
      if (!url && typeof fmt.decipher === "function") {
        try {
          url = await fmt.decipher(yt.session.player);
        } catch {
          url = undefined;
        }
      }
      if (!url) continue;
      candidates.push({
        url,
        mimeType: (fmt.mime_type || "audio/mp4").split(";")[0].trim(),
        bitrate: fmt.bitrate ?? 0,
        contentLength: fmt.content_length ? Number(fmt.content_length) : undefined,
      });
    }

    const best = pickBestAudioFormat(candidates);
    if (!best) return null;
    return {
      url: best.url,
      mimeType: best.mimeType,
      contentLength: best.contentLength,
      source: `innertube:${clientType}`,
    };
  } catch {
    return null;
  }
}

interface SaavnSongResult {
  name?: string;
  duration?: number | string | null;
  playCount?: number | string | null;
  language?: string;
  artists?: {
    primary?: Array<{ name?: string }>;
  };
  downloadUrl?: Array<{ quality?: string; url?: string }>;
}

const SAAVN_API_BASES = [
  "https://saavn.sumit.co/api",
  "https://jiosaavn-api-privatecvc2.vercel.app",
];

const UNWANTED_VARIANT_WORDS = [
  "instrumental",
  "karaoke",
  "sped up",
  "slowed",
  "reverb",
  "8d",
  "lofi",
  "lo-fi",
  "remix",
  "cover",
];

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#039;|&apos;/gi, "'");
}

async function resolveViaJioSaavn(hint?: AudioResolveHint): Promise<ResolvedAudioStream | null> {
  if (!hint?.title) return null;
  const cleanedTitle = cleanTrackQuery(hint.title);
  if (!cleanedTitle) return null;

  const cleanedArtist = (hint.artist ?? "")
    .replace(/\s*-\s*Topic$/i, "")
    .replace(/VEVO$/i, "")
    .replace(/\bOfficial\b/gi, "")
    .trim();

  const query =
    cleanedArtist && !cleanedTitle.toLowerCase().includes(cleanedArtist.toLowerCase())
      ? `${cleanedTitle} ${cleanedArtist}`
      : cleanedTitle;

  const wantedLower = cleanedTitle.toLowerCase();

  for (const base of SAAVN_API_BASES) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(
        `${base}/search/songs?query=${encodeURIComponent(query)}&limit=10`,
        {
          signal: controller.signal,
          headers: { Accept: "application/json" },
        }
      );
      if (!res.ok) continue;
      const json = (await res.json()) as {
        data?: { results?: SaavnSongResult[] };
      };
      const results = json.data?.results ?? [];
      if (results.length === 0) continue;

      let best: { score: number; url: string } | null = null;

      for (const song of results) {
        const downloads = song.downloadUrl ?? [];
        const preferred =
          downloads.find((d) => d.quality === "320kbps" && d.url) ??
          downloads.find((d) => d.quality === "160kbps" && d.url) ??
          downloads.find((d) => d.url);
        if (!preferred?.url) continue;

        const nameLower = decodeHtmlEntities(song.name ?? "").toLowerCase();
        const langLower = (song.language ?? "").toLowerCase();
        const primaryArtists = (song.artists?.primary ?? [])
          .map((a) => decodeHtmlEntities(a.name ?? "").toLowerCase())
          .join(" ");

        let score = 0;

        // Penalize instrumental/karaoke/remix knockoffs unless requested in the YouTube title
        if (langLower === "instrumental" && !wantedLower.includes("instrumental")) {
          score -= 50;
        }
        for (const word of UNWANTED_VARIANT_WORDS) {
          if (nameLower.includes(word) && !wantedLower.includes(word)) {
            score -= 40;
          }
        }

        // Reward title word overlap
        const titleWords = wantedLower.split(/\s+/).filter((w) => w.length >= 2);
        let matchedWords = 0;
        for (const w of titleWords) {
          if (nameLower.includes(w) || primaryArtists.includes(w)) matchedWords++;
        }
        if (titleWords.length > 0) {
          score += (matchedWords / titleWords.length) * 40;
        }

        // Reward artist match
        if (cleanedArtist && primaryArtists.includes(cleanedArtist.toLowerCase())) {
          score += 25;
        }

        // Reward popularity (originals have much higher playCount than random covers)
        const plays = Number(song.playCount ?? 0);
        if (plays > 0) {
          score += Math.min(25, Math.log10(plays + 1) * 4);
        }

        // Reward close duration match when available
        const songDur = Number(song.duration ?? 0);
        if (hint.durationSec && hint.durationSec > 0 && songDur > 0) {
          const diff = Math.abs(songDur - hint.durationSec);
          if (diff <= 15) score += 20;
          else if (diff <= 30) score += 10;
          else if (diff > 90) score -= 20;
        }

        if (!best || score > best.score) {
          best = { score, url: preferred.url };
        }
      }

      if (best && best.score >= 15) {
        return {
          url: best.url,
          mimeType: "audio/mp4",
          source: `jiosaavn:${base}`,
        };
      }
    } catch {
      // Try next mirror
    } finally {
      clearTimeout(timer);
    }
  }

  return null;
}

export async function resolveAudioStream(
  videoId: string,
  forceRefresh = false,
  hint?: AudioResolveHint
): Promise<ResolvedAudioStream | null> {
  if (!VIDEO_ID_REGEX.test(videoId)) return null;

  if (!forceRefresh) {
    const cached = getCached(videoId);
    if (cached) return cached;
  }

  // 1. Direct Innertube (iOS -> Android) — fast on local/residential IPs
  const iosRes = await resolveViaInnertube(videoId, ClientType.IOS);
  if (iosRes) {
    setCached(videoId, iosRes);
    return iosRes;
  }

  const androidRes = await resolveViaInnertube(videoId, ClientType.ANDROID);
  if (androidRes) {
    setCached(videoId, androidRes);
    return androidRes;
  }

  // 2. JioSaavn 320kbps AAC CDN smart-match fallback (reliable on cloud datacenter IPs like Render)
  const saavnRes = await resolveViaJioSaavn(hint);
  if (saavnRes) {
    setCached(videoId, saavnRes);
    return saavnRes;
  }

  return null;
}
