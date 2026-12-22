import { getYouTubeThumbnail, MOOD_PRESETS, type QueueItem } from "@vibequeue/shared";
import { cleanTrackQuery } from "./lyrics.js";
import { searchYouTube } from "./youtube.js";

export interface AutoDjCandidate {
  videoId: string;
  title: string;
  channelName: string;
  thumbnailUrl: string;
  durationSec: number;
  reason?: string;
}

const COMPILATION_REGEX =
  /\b(full\s*album|1\s*hour|2\s*hours|\d+\s*minutes\s*of|nonstop|non-stop|megamix|top\s*\d+|best\s*songs\s*of|playlist|compilation|mashup|jukebox|reaction|karaoke|instrumental|slowed|reverb|nightcore|8d\s*audio)\b/i;

export function normalizeTrackTitle(rawTitle: string): string {
  return cleanTrackQuery(rawTitle)
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim();
}

function cleanChannelName(channel: string): string {
  return channel
    .replace(/\s*-\s*Topic$/i, "")
    .replace(/VEVO$/i, "")
    .replace(/\bOfficial\b/gi, "")
    .trim();
}

function isReasonableSong(
  title: string,
  durationSec: number,
  maxDurationSec: number,
  allowLong = false
): boolean {
  if (!allowLong && COMPILATION_REGEX.test(title)) return false;
  if (durationSec > 0 && durationSec < 60) return false;
  if (maxDurationSec > 0 && durationSec > maxDurationSec) return false;
  // Filter out long compilations/albums (> 9 min) unless explicitly allowed (e.g. lo-fi study room)
  if (!allowLong && durationSec > 540) return false;
  return true;
}

function shuffle<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Picks up to `count` vibe-matched recommendations based on the room's most-upvoted
 * and recently played tracks, avoiding duplicates, Shorts, compilations, and artist repeats.
 */
export async function getAutoDjRecommendations(params: {
  history: QueueItem[];
  queue: QueueItem[];
  nowPlaying: QueueItem | null;
  maxSongDurationSec: number;
  count?: number;
}): Promise<AutoDjCandidate[]> {
  const count = params.count ?? 2;

  // Only exclude currently playing, queued, and the most recent 25 history tracks
  // so long-running / daily-reused rooms never exhaust all recommendations
  const recentHistory = params.history.slice(-25);
  const allKnown = [
    ...recentHistory,
    ...params.queue,
    ...(params.nowPlaying ? [params.nowPlaying] : []),
  ];

  const seenVideoIds = new Set<string>(allKnown.map((i) => i.youtubeVideoId));
  const seenNormalizedTitles = new Set<string>(
    allKnown.map((i) => normalizeTrackTitle(i.title)).filter(Boolean)
  );

  // Rank seeds: prefer non-skipped, human-added tracks sorted by netVotes DESC, then recency DESC
  const seedPool = [
    ...params.history.filter((t) => t.status === "PLAYED"),
    ...(params.nowPlaying ? [params.nowPlaying] : []),
  ].sort((a, b) => {
    const aHuman = a.isAutoDj ? 0 : 1;
    const bHuman = b.isAutoDj ? 0 : 1;
    if (bHuman !== aHuman) return bHuman - aHuman;
    if (b.netVotes !== a.netVotes) return b.netVotes - a.netVotes;
    const ta = new Date(a.playedAt ?? a.addedAt).getTime();
    const tb = new Date(b.playedAt ?? b.addedAt).getTime();
    return tb - ta;
  });

  // Pick up to 2 distinct seeds (different artists if available) for better variety
  const seeds: QueueItem[] = [];
  const usedSeedChannels = new Set<string>();
  for (const candidate of seedPool) {
    if (seeds.length >= 2) break;
    const ch = cleanChannelName(candidate.channelName).toLowerCase();
    if (seeds.length === 0 || !usedSeedChannels.has(ch)) {
      seeds.push(candidate);
      usedSeedChannels.add(ch);
    }
  }
  if (seeds.length < 2 && seedPool.length > 1) {
    const fallbackSeed = seedPool.find((s) => !seeds.includes(s));
    if (fallbackSeed) seeds.push(fallbackSeed);
  }

  const picks: AutoDjCandidate[] = [];
  const pickedChannels = new Set<string>();

  const tryAddCandidate = (c: AutoDjCandidate, allowLong = false): boolean => {
    if (picks.length >= count) return false;
    if (seenVideoIds.has(c.videoId)) return false;
    const normTitle = normalizeTrackTitle(c.title);
    if (normTitle && seenNormalizedTitles.has(normTitle)) return false;
    if (!isReasonableSong(c.title, c.durationSec, params.maxSongDurationSec, allowLong)) return false;

    const ch = cleanChannelName(c.channelName).toLowerCase();
    // Avoid queuing 2 songs by the exact same artist in one Auto-DJ batch
    if (ch && pickedChannels.has(ch)) return false;

    seenVideoIds.add(c.videoId);
    if (normTitle) seenNormalizedTitles.add(normTitle);
    if (ch) pickedChannels.add(ch);
    picks.push(c);
    return true;
  };

  // Build targeted discovery queries from our top seeds.
  // Note: Searching "songs similar to <title>" on YouTube mostly returns re-uploads of <title>,
  // so artist-based queries yield far better distinct songs.
  const queries: Array<{ query: string; seedTitle: string }> = [];
  if (seeds[0]) {
    const s0Title = cleanTrackQuery(seeds[0].title);
    const s0Artist = cleanChannelName(seeds[0].channelName);
    if (s0Artist) {
      queries.push({
        query: `${s0Artist} official audio`,
        seedTitle: s0Title,
      });
    } else {
      queries.push({
        query: `${s0Title} music`,
        seedTitle: s0Title,
      });
    }
    if (seeds[1]) {
      const s1Title = cleanTrackQuery(seeds[1].title);
      const s1Artist = cleanChannelName(seeds[1].channelName);
      if (s1Artist) {
        queries.push({
          query: `${s1Artist} official audio`,
          seedTitle: s1Title,
        });
      }
    }
    if (s0Artist) {
      queries.push({
        query: `${s0Artist} popular songs`,
        seedTitle: s0Title,
      });
    }
  }

  for (const { query, seedTitle } of queries) {
    if (picks.length >= count) break;
    const searchRes = await searchYouTube(query);
    if (!searchRes.apiKeyConfigured || searchRes.results.length === 0) continue;

    // Shuffle top results slightly so repeated runs don't always return the exact same #1
    const candidates = shuffle(searchRes.results);
    for (const r of candidates) {
      if (picks.length >= count) break;
      tryAddCandidate({
        ...r,
        reason: `Auto-DJ · Inspired by "${seedTitle}"`,
      });
    }
  }

  // Fallback to shuffled curated preset tracks (skipping 1-hour study mixes unless room is lo-fi)
  if (picks.length < count) {
    const isLofiRoom = seeds.some((s) => /lofi|lo-fi|study|chill beats/i.test(s.title));
    const presetTracks = shuffle(
      MOOD_PRESETS.filter((p) => isLofiRoom || p.id !== "lofi-study").flatMap((p) => p.tracks)
    );
    for (const track of presetTracks) {
      if (picks.length >= count) break;
      tryAddCandidate(
        {
          videoId: track.youtubeVideoId,
          title: track.title,
          channelName: track.channelName,
          thumbnailUrl: getYouTubeThumbnail(track.youtubeVideoId),
          durationSec: track.durationSec,
          reason: "Auto-DJ · Crowd Pleaser Pick",
        },
        isLofiRoom
      );
    }

    // Last-resort safety net: if every preset track was recently played in this room,
    // allow re-picking any preset track not currently playing or queued so Auto-DJ never stalls.
    if (picks.length < count) {
      const activeIds = new Set<string>([
        ...params.queue.map((i) => i.youtubeVideoId),
        ...(params.nowPlaying ? [params.nowPlaying.youtubeVideoId] : []),
        ...picks.map((p) => p.videoId),
      ]);
      for (const track of presetTracks) {
        if (picks.length >= count) break;
        if (activeIds.has(track.youtubeVideoId)) continue;
        activeIds.add(track.youtubeVideoId);
        picks.push({
          videoId: track.youtubeVideoId,
          title: track.title,
          channelName: track.channelName,
          thumbnailUrl: getYouTubeThumbnail(track.youtubeVideoId),
          durationSec: track.durationSec,
          reason: "Auto-DJ · Crowd Pleaser Encore",
        });
      }
    }
  }

  return picks;
}
