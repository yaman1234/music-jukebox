import type { QueueItem, SongAnalytics, VenueAnalytics } from "@vibequeue/shared";

const DAY_MS = 24 * 60 * 60 * 1000;
const LIST_SIZE = 10;
/** A song needs this many plays before its skip rate means anything */
const MIN_PLAYS_FOR_SKIP_RANKING = 2;

function createHourReader(timeZone: string): (ms: number) => number {
  const options = { hour: "numeric", hourCycle: "h23" } as const;
  let format: Intl.DateTimeFormat;
  try {
    format = new Intl.DateTimeFormat("en-US", { ...options, timeZone });
  } catch {
    format = new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" });
  }
  return (ms) => Number(format.format(ms)) % 24;
}

export function buildVenueAnalytics(params: {
  /** Songs that finished or were skipped */
  tracks: QueueItem[];
  /** Times at which a guest arrived (first visit or return) */
  visitTimesMs: number[];
  rangeDays: number;
  timeZone: string;
  nowMs?: number;
}): VenueAnalytics {
  const sinceMs = (params.nowMs ?? Date.now()) - params.rangeDays * DAY_MS;
  const hourOf = createHourReader(params.timeZone);
  const hourly = Array.from({ length: 24 }, (_, hour) => ({ hour, visits: 0, plays: 0 }));
  const songs = new Map<string, SongAnalytics>();
  let plays = 0;
  let skips = 0;

  for (const track of params.tracks) {
    if (track.status !== "PLAYED" && track.status !== "SKIPPED") continue;
    const playedMs = Date.parse(track.playedAt ?? track.addedAt);
    if (!(playedMs >= sinceMs)) continue;
    const skipped = track.status === "SKIPPED" ? 1 : 0;
    plays += 1;
    skips += skipped;
    hourly[hourOf(playedMs)].plays += 1;

    const song = songs.get(track.youtubeVideoId) ?? {
      youtubeVideoId: track.youtubeVideoId,
      title: track.title,
      channelName: track.channelName,
      plays: 0,
      skips: 0,
      netVotes: 0,
    };
    song.plays += 1;
    song.skips += skipped;
    song.netVotes += track.netVotes;
    songs.set(track.youtubeVideoId, song);
  }

  let visits = 0;
  for (const visitMs of params.visitTimesMs) {
    if (!(visitMs >= sinceMs)) continue;
    visits += 1;
    hourly[hourOf(visitMs)].visits += 1;
  }

  const busiest = hourly.reduce((best, h) => (h.visits > best.visits ? h : best));
  const all = [...songs.values()];

  return {
    rangeDays: params.rangeDays,
    plays,
    skips,
    visits,
    uniqueSongs: all.length,
    peakHour: busiest.visits > 0 ? busiest.hour : null,
    hourly,
    topSongs: [...all]
      .sort((a, b) => b.plays - b.skips - (a.plays - a.skips) || b.netVotes - a.netVotes)
      .slice(0, LIST_SIZE),
    mostSkipped: all
      .filter((s) => s.skips > 0 && s.plays >= MIN_PLAYS_FOR_SKIP_RANKING)
      .sort((a, b) => b.skips / b.plays - a.skips / a.plays || b.skips - a.skips)
      .slice(0, LIST_SIZE),
  };
}
