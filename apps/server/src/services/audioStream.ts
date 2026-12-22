import { ClientType, Innertube } from "youtubei.js";

export interface ResolvedAudioStream {
  url: string;
  mimeType: string;
  contentLength?: number;
  source: string;
}

interface CacheEntry {
  value: ResolvedAudioStream;
  expiresAt: number;
}

const VIDEO_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;
const CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes
const MAX_CACHE = 200;
const MIRROR_TIMEOUT_MS = 4500;

const audioCache = new Map<string, CacheEntry>();

const DEFAULT_PIPED_MIRRORS = [
  "https://pipedapi.kavin.rocks",
  "https://pipedapi.adminforge.de",
  "https://api.piped.yt",
];

const DEFAULT_INVIDIOUS_MIRRORS = [
  "https://inv.nadeko.net",
  "https://yewtu.be",
];

let innertubeIosPromise: Promise<Innertube> | null = null;
let innertubeAndroidPromise: Promise<Innertube> | null = null;
let innertubeWebCookiePromise: Promise<Innertube> | null = null;

function getInnertube(clientType: ClientType): Promise<Innertube> {
  const cookie = process.env.YOUTUBE_COOKIE?.trim() || undefined;
  if (clientType === ClientType.WEB) {
    if (!innertubeWebCookiePromise) {
      innertubeWebCookiePromise = Innertube.create({
        cookie,
      }).catch((err) => {
        innertubeWebCookiePromise = null;
        throw err;
      });
    }
    return innertubeWebCookiePromise;
  }
  if (clientType === ClientType.IOS) {
    if (!innertubeIosPromise) {
      innertubeIosPromise = Innertube.create({
        client_type: ClientType.IOS,
        cookie,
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
      cookie,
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

  const sorted = valid.sort((a, b) => b.bitrate - a.bitrate);
  return sorted[0] ?? null;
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

async function resolveViaPiped(baseUrl: string, videoId: string): Promise<ResolvedAudioStream | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), MIRROR_TIMEOUT_MS);
  try {
    const cleanBase = baseUrl.replace(/\/+$/, "");
    const res = await fetch(`${cleanBase}/streams/${videoId}`, {
      signal: controller.signal,
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      audioStreams?: Array<{
        url?: string;
        mimeType?: string;
        bitrate?: number;
        contentLength?: number;
      }>;
    };
    const candidates: RawAudioCandidate[] = (data.audioStreams ?? [])
      .filter((s) => Boolean(s.url))
      .map((s) => ({
        url: s.url!,
        mimeType: (s.mimeType || "audio/mp4").split(";")[0].trim(),
        bitrate: s.bitrate ?? 0,
        contentLength: s.contentLength,
      }));
    const best = pickBestAudioFormat(candidates);
    if (!best) return null;
    return {
      url: best.url,
      mimeType: best.mimeType,
      contentLength: best.contentLength,
      source: `piped:${cleanBase}`,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function resolveViaInvidious(
  baseUrl: string,
  videoId: string
): Promise<ResolvedAudioStream | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), MIRROR_TIMEOUT_MS);
  try {
    const cleanBase = baseUrl.replace(/\/+$/, "");
    const res = await fetch(`${cleanBase}/api/v1/videos/${videoId}?fields=adaptiveFormats`, {
      signal: controller.signal,
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      adaptiveFormats?: Array<{
        url?: string;
        type?: string;
        bitrate?: string | number;
        clen?: string | number;
      }>;
    };
    const candidates: RawAudioCandidate[] = (data.adaptiveFormats ?? [])
      .filter((f) => Boolean(f.url) && (f.type ?? "").toLowerCase().startsWith("audio/"))
      .map((f) => ({
        url: f.url!,
        mimeType: (f.type || "audio/mp4").split(";")[0].trim(),
        bitrate: Number(f.bitrate ?? 0),
        contentLength: f.clen ? Number(f.clen) : undefined,
      }));
    const best = pickBestAudioFormat(candidates);
    if (!best) return null;
    return {
      url: best.url,
      mimeType: best.mimeType,
      contentLength: best.contentLength,
      source: `invidious:${cleanBase}`,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function resolveAudioStream(
  videoId: string,
  forceRefresh = false
): Promise<ResolvedAudioStream | null> {
  if (!VIDEO_ID_REGEX.test(videoId)) return null;

  if (!forceRefresh) {
    const cached = getCached(videoId);
    if (cached) return cached;
  }

  // 1. User-configured Piped / Invidious instance takes top priority if set
  const customPiped = process.env.PIPED_API_URL?.trim();
  if (customPiped) {
    const res = await resolveViaPiped(customPiped, videoId);
    if (res) {
      setCached(videoId, res);
      return res;
    }
  }
  const customInvidious = process.env.INVIDIOUS_API_URL?.trim();
  if (customInvidious) {
    const res = await resolveViaInvidious(customInvidious, videoId);
    if (res) {
      setCached(videoId, res);
      return res;
    }
  }

  // 2. Direct Innertube: if YOUTUBE_COOKIE is configured, try authenticated WEB client first
  if (process.env.YOUTUBE_COOKIE?.trim()) {
    const webRes = await resolveViaInnertube(videoId, ClientType.WEB);
    if (webRes) {
      setCached(videoId, webRes);
      return webRes;
    }
  }

  // Try unauthenticated IOS -> ANDROID Innertube clients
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

  // 3. Fallback to public Piped / Invidious mirrors (helps if datacenter IP is rate-limited)
  for (const mirror of DEFAULT_PIPED_MIRRORS) {
    const res = await resolveViaPiped(mirror, videoId);
    if (res) {
      setCached(videoId, res);
      return res;
    }
  }

  for (const mirror of DEFAULT_INVIDIOUS_MIRRORS) {
    const res = await resolveViaInvidious(mirror, videoId);
    if (res) {
      setCached(videoId, res);
      return res;
    }
  }

  return null;
}
