"use client";

import { useEffect, useState } from "react";
import { BarChart3, Loader2, X } from "lucide-react";
import type { SongAnalytics, VenueAnalytics } from "@vibequeue/shared";

const RANGES = [7, 30, 90];

function formatHour(hour: number): string {
  return `${hour % 12 === 0 ? 12 : hour % 12} ${hour < 12 ? "AM" : "PM"}`;
}

function percent(part: number, whole: number): string {
  return whole > 0 ? `${Math.round((part / whole) * 100)}%` : "–";
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

/** One measure per chart: arrivals and songs have different scales. */
function HourChart({
  title,
  unit,
  values,
}: {
  title: string;
  unit: string;
  values: number[];
}) {
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(...values);
  const peak = max > 0 ? values.indexOf(max) : null;
  const shown = active ?? peak;

  return (
    <figure>
      <figcaption className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-semibold text-zinc-200">{title}</span>
        <span className="text-[11px] tabular-nums text-zinc-400" aria-live="polite">
          {shown === null
            ? "No data yet"
            : `${active === null ? "Busiest: " : ""}${formatHour(shown)} · ${plural(values[shown], unit)}`}
        </span>
      </figcaption>
      <div
        className="mt-2 flex h-28 border-b border-zinc-700"
        onMouseLeave={() => setActive(null)}
      >
        {values.map((value, hour) => (
          <button
            key={hour}
            type="button"
            onMouseEnter={() => setActive(hour)}
            onFocus={() => setActive(hour)}
            onBlur={() => setActive(null)}
            onClick={() => setActive(hour)}
            aria-label={`${formatHour(hour)}: ${plural(value, unit)}`}
            className="flex h-full min-w-0 flex-1 items-end justify-center px-px outline-none"
          >
            <span
              className={`w-full max-w-[24px] rounded-t ${
                active === null || active === hour ? "bg-violet-500" : "bg-violet-500/40"
              }`}
              style={{ height: value > 0 ? `${Math.max(3, (value / max) * 100)}%` : 0 }}
            />
          </button>
        ))}
      </div>
      <div className="mt-1 grid grid-cols-4 text-[10px] text-zinc-500" aria-hidden="true">
        {[0, 6, 12, 18].map((h) => (
          <span key={h}>{formatHour(h)}</span>
        ))}
      </div>
    </figure>
  );
}

function SongTable({
  title,
  songs,
  empty,
}: {
  title: string;
  songs: SongAnalytics[];
  empty: string;
}) {
  return (
    <div>
      <h3 className="text-xs font-semibold text-zinc-200">{title}</h3>
      {songs.length === 0 ? (
        <p className="mt-2 text-xs text-zinc-500">{empty}</p>
      ) : (
        <table className="mt-1.5 w-full text-left text-xs">
          <thead className="text-[11px] text-zinc-500">
            <tr>
              <th className="py-1 font-medium">Song</th>
              <th className="w-14 py-1 text-right font-medium">Plays</th>
              <th className="w-16 py-1 text-right font-medium">Skipped</th>
            </tr>
          </thead>
          <tbody>
            {songs.map((song) => (
              <tr key={song.youtubeVideoId} className="border-t border-zinc-800">
                <td className="py-1.5 pr-2">
                  <span className="line-clamp-2 break-words text-zinc-200">{song.title}</span>
                  <span className="block text-[11px] text-zinc-500">{song.channelName}</span>
                </td>
                <td className="text-right tabular-nums text-zinc-300">{song.plays}</td>
                <td className="text-right tabular-nums text-zinc-300">
                  {percent(song.skips, song.plays)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

interface AnalyticsModalProps {
  load: (rangeDays: number) => Promise<VenueAnalytics>;
  onClose: () => void;
}

export function AnalyticsModal({ load, onClose }: AnalyticsModalProps) {
  const [rangeDays, setRangeDays] = useState(30);
  const [data, setData] = useState<VenueAnalytics | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    load(rangeDays)
      .then((result) => {
        if (!cancelled) setData(result);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not load analytics");
      });
    return () => {
      cancelled = true;
    };
  }, [load, rangeDays]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const stats = data
    ? [
        { label: "Busiest hour", value: data.peakHour === null ? "–" : formatHour(data.peakHour) },
        { label: "Visits", value: String(data.visits) },
        { label: "Songs played", value: String(data.plays) },
        { label: "Skip rate", value: percent(data.skips, data.plays) },
      ]
    : [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Venue analytics"
        className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-zinc-800 px-4 py-3">
          <h2 className="flex items-center gap-2 text-sm font-bold text-white">
            <BarChart3 className="h-4 w-4 text-violet-400" /> Venue analytics
          </h2>
          <div className="flex items-center gap-2">
            <div className="flex rounded-lg bg-zinc-950 p-0.5 ring-1 ring-zinc-800">
              {RANGES.map((days) => (
                <button
                  key={days}
                  type="button"
                  aria-pressed={rangeDays === days}
                  aria-label={`Last ${days} days`}
                  onClick={() => setRangeDays(days)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
                    rangeDays === days ? "bg-violet-600 text-white" : "text-zinc-400 hover:text-white"
                  }`}
                >
                  {days}
                  <span className="sm:hidden">d</span>
                  <span className="hidden sm:inline"> days</span>
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1 text-zinc-400 transition hover:bg-zinc-800 hover:text-white"
              aria-label="Close analytics"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="space-y-5 overflow-y-auto p-4">
          {error ? (
            <p role="alert" className="py-8 text-center text-sm text-red-300">
              {error}
            </p>
          ) : !data ? (
            <p className="flex items-center justify-center gap-2 py-8 text-sm text-zinc-400">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading analytics
            </p>
          ) : (
            <>
              <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                {stats.map((stat) => (
                  <div key={stat.label}>
                    <dt className="text-[11px] text-zinc-400">{stat.label}</dt>
                    <dd className="mt-0.5 text-2xl font-semibold text-white">{stat.value}</dd>
                  </div>
                ))}
              </dl>
              <div className="grid gap-5 sm:grid-cols-2">
                <HourChart
                  title="Visits by hour"
                  unit="visit"
                  values={data.hourly.map((h) => h.visits)}
                />
                <HourChart
                  title="Songs played by hour"
                  unit="song"
                  values={data.hourly.map((h) => h.plays)}
                />
              </div>
              <div className="grid gap-5 sm:grid-cols-2">
                <SongTable title="Top songs" songs={data.topSongs} empty="No songs played yet." />
                <SongTable
                  title="Most skipped"
                  songs={data.mostSkipped}
                  empty="Nothing has been skipped among songs played at least twice."
                />
              </div>
              <p className="text-[11px] leading-relaxed text-zinc-500">
                Hours are in your local time. A visit is someone joining, or coming back after at
                least 30 minutes. Skips include host skips, crowd votes and videos that failed to
                play.
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
