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
  language?: string;
  genre?: string;
  artists?: string;
  count?: number;
}): Promise<AutoDjCandidate[]> {
  const count = params.count ?? 2;
  const prefLanguages = (params.language ?? "")
    .split(",")
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 6);
  const prefGenres = (params.genre ?? "")
    .split(",")
    .map((g) => g.trim())
    .filter(Boolean)
    .slice(0, 6);
  const prefArtists = (params.artists ?? "")
    .split(",")
    .map((a) => a.trim())
    .filter(Boolean)
    .slice(0, 8);
  const hasCustomPrefs = Boolean(
    prefLanguages.length > 0 || prefGenres.length > 0 || prefArtists.length > 0
  );
  const allowLongFromGenre = prefGenres.some((g) =>
    /lofi|lo-fi|study|ambient|chill\s*beats/i.test(g)
  );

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

  // Skip-Aware Filtering: avoid artists whose tracks were skipped or negatively voted in this room
  // (unless the Host explicitly requested that artist in autoDjArtists)
  const explicitArtistTokens = prefArtists.map((a) => a.toLowerCase());
  const dislikedChannels = new Set<string>();
  for (const h of recentHistory) {
    if (h.status === "SKIPPED" || h.netVotes < 0) {
      const ch = cleanChannelName(h.channelName).toLowerCase();
      if (!ch) continue;
      const isExplicitlyRequested = explicitArtistTokens.some(
        (tok) => ch.includes(tok) || tok.includes(ch)
      );
      if (!isExplicitlyRequested) {
        dislikedChannels.add(ch);
      }
    }
  }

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

  const tryAddCandidate = (
    c: AutoDjCandidate,
    allowLong = false,
    allowSameChannel = false
  ): boolean => {
    if (picks.length >= count) return false;
    if (seenVideoIds.has(c.videoId)) return false;
    const normTitle = normalizeTrackTitle(c.title);
    if (normTitle && seenNormalizedTitles.has(normTitle)) return false;
    if (!isReasonableSong(c.title, c.durationSec, params.maxSongDurationSec, allowLong)) return false;

    const ch = cleanChannelName(c.channelName).toLowerCase();
    // Skip-Aware: avoid artists that the room recently skipped or downvoted
    if (ch && dislikedChannels.has(ch)) return false;
    // Avoid queuing 2 songs by the exact same artist in one Auto-DJ batch unless user requested 1 specific artist
    if (!allowSameChannel && ch && pickedChannels.has(ch)) return false;

    seenVideoIds.add(c.videoId);
    if (normTitle) seenNormalizedTitles.add(normTitle);
    if (ch) pickedChannels.add(ch);
    picks.push(c);
    return true;
  };

  // Build targeted discovery queries.
  // 1) If the Host configured Auto-DJ preferences (Artists, Language, Genre), prioritize those first!
  // 2) Otherwise (or to top up), derive artist-based queries from the room's top history seeds.
  const queries: Array<{ query: string; reasonLabel: string; allowSameChannel?: boolean }> = [];

  if (prefArtists.length > 0) {
    const shuffledArtists = shuffle(prefArtists);
    const shuffledGenres = shuffle(prefGenres);
    const singleArtistOnly = prefArtists.length === 1;
    for (let i = 0; i < Math.min(3, shuffledArtists.length); i++) {
      const artist = shuffledArtists[i];
      const genreHint = shuffledGenres.length > 0 ? shuffledGenres[i % shuffledGenres.length] : "";
      queries.push({
        query: `${artist} ${genreHint ? `${genreHint} ` : ""}official audio`.trim(),
        reasonLabel: `Auto-DJ · ${artist}${genreHint ? ` (${genreHint})` : ""}`,
        allowSameChannel: singleArtistOnly,
      });
    }
    if (singleArtistOnly) {
      queries.push({
        query: `${shuffledArtists[0]} popular songs`,
        reasonLabel: `Auto-DJ · ${shuffledArtists[0]}`,
        allowSameChannel: true,
      });
    }
  }

  if (prefLanguages.length > 0 || prefGenres.length > 0) {
    const shuffledLangs = prefLanguages.length > 0 ? shuffle(prefLanguages) : [""];
    const shuffledGenres = prefGenres.length > 0 ? shuffle(prefGenres) : [""];
    const comboCount = Math.min(4, Math.max(shuffledLangs.length, shuffledGenres.length, 2));
    const seenCombos = new Set<string>();
    for (let i = 0; i < comboCount; i++) {
      const lang = shuffledLangs[i % shuffledLangs.length];
      const genre = shuffledGenres[i % shuffledGenres.length];
      const combo = [lang, genre].filter(Boolean).join(" ");
      if (!combo || seenCombos.has(combo.toLowerCase())) continue;
      seenCombos.add(combo.toLowerCase());
      queries.push({
        query: `${combo} hit songs official audio`,
        reasonLabel: `Auto-DJ · ${combo}`,
      });
    }
    const primaryCombo = [shuffledLangs[0], shuffledGenres[0]].filter(Boolean).join(" ");
    if (primaryCombo) {
      queries.push({
        query: `best ${primaryCombo} songs`,
        reasonLabel: `Auto-DJ · ${primaryCombo}`,
      });
    }
  }

  if (!hasCustomPrefs && seeds[0]) {
    const s0Title = cleanTrackQuery(seeds[0].title);
    const s0Artist = cleanChannelName(seeds[0].channelName);
    if (s0Artist) {
      queries.push({
        query: `${s0Artist} official audio`,
        reasonLabel: `Auto-DJ · Inspired by "${s0Title}"`,
      });
    } else {
      queries.push({
        query: `${s0Title} music`,
        reasonLabel: `Auto-DJ · Inspired by "${s0Title}"`,
      });
    }
    if (seeds[1]) {
      const s1Title = cleanTrackQuery(seeds[1].title);
      const s1Artist = cleanChannelName(seeds[1].channelName);
      if (s1Artist) {
        queries.push({
          query: `${s1Artist} official audio`,
          reasonLabel: `Auto-DJ · Inspired by "${s1Title}"`,
        });
      }
    }
    if (s0Artist) {
      queries.push({
        query: `${s0Artist} popular songs`,
        reasonLabel: `Auto-DJ · Inspired by "${s0Title}"`,
      });
    }
  }

  for (const { query, reasonLabel, allowSameChannel } of queries) {
    if (picks.length >= count) break;
    const searchRes = await searchYouTube(query);
    if (!searchRes.apiKeyConfigured || searchRes.results.length === 0) continue;

    // Shuffle top results slightly so repeated runs don't always return the exact same #1
    const candidates = shuffle(searchRes.results);
    for (const r of candidates) {
      if (picks.length >= count) break;
      tryAddCandidate(
        {
          ...r,
          reason: reasonLabel,
        },
        allowLongFromGenre,
        Boolean(allowSameChannel)
      );
    }
  }

  // Fallback to shuffled curated preset tracks — prioritizing presets matching configured language/genre
  if (picks.length < count) {
    const isLofiRoom =
      allowLongFromGenre || seeds.some((s) => /lofi|lo-fi|study|chill beats/i.test(s.title));
    const matchesPreset = (p: (typeof MOOD_PRESETS)[number]) => {
      const pGenres = p.autoDj.genre.toLowerCase();
      const pLang = p.autoDj.language.toLowerCase();
      const genreHit = prefGenres.some((g) => pGenres.includes(g.toLowerCase()));
      const langHit = prefLanguages.some((l) => pLang.includes(l.toLowerCase()));
      return genreHit || langHit;
    };
    const matchingPresets = MOOD_PRESETS.filter((p) => (isLofiRoom || p.id !== "lofi-study") && matchesPreset(p));
    const otherPresets = MOOD_PRESETS.filter((p) => (isLofiRoom || p.id !== "lofi-study") && !matchesPreset(p));
    const presetTracks = [
      ...shuffle(matchingPresets.flatMap((p) => p.tracks)),
      ...shuffle(otherPresets.flatMap((p) => p.tracks)),
    ];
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
