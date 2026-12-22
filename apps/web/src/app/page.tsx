"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  Activity,
  ChevronDown,
  ChevronUp,
  Clock,
  Disc3,
  ExternalLink,
  Flame,
  Headphones,
  History,
  KeyRound,
  ListMusic,
  Mic2,
  Music2,
  QrCode,
  Radio,
  Scissors,
  Sparkles,
  ThumbsUp,
  Users,
  X,
} from "lucide-react";
import { MOOD_PRESETS } from "@vibequeue/shared";
import {
  getRecentRooms,
  removeRecentRoom,
  saveRecentRoom,
  type RecentRoomEntry,
} from "@/lib/recentRooms";

const SERVER_URL = process.env.NEXT_PUBLIC_SERVER_URL ?? "http://localhost:4000";

interface RoomMeta {
  status: "ACTIVE" | "ENDED";
  playedCount: number;
  queueLength: number;
}

interface GlobalStats {
  activeRooms: number;
  onlineListeners: number;
  totalRooms: number;
  songsPlayed: number;
  availablePlaylists: number;
}

interface ActiveRoomSummary {
  code: string;
  name: string;
  hasPasscode: boolean;
  keepActive?: boolean;
  playbackMode: "HOST_ONLY" | "SYNCED";
  votingMode: "CLASSIC" | "TOKENS";
  onlineCount: number;
  queueLength: number;
  nowPlayingTitle: string | null;
  createdAt: string;
}

interface RecentSongItem {
  youtubeVideoId: string;
  title: string;
  channelName: string;
  thumbnailUrl: string;
  netVotes: number;
  addedByNickname: string;
  roomCode: string;
  roomName: string;
  playedAt: string;
}

interface FavoriteSongItem {
  youtubeVideoId: string;
  title: string;
  channelName: string;
  thumbnailUrl: string;
  totalVotes: number;
  playCount: number;
}

const HOW_IT_WORKS_STEPS = [
  {
    step: "1",
    title: "Create a Room",
    description:
      "Name your session, optionally pick a starter mood playlist or set a 4-digit private PIN.",
    icon: Radio,
    accent: "text-violet-400 bg-violet-500/15 ring-violet-500/30",
  },
  {
    step: "2",
    title: "Share Code or QR",
    description:
      "Friends scan the QR code or enter the short room code on their phone—zero sign-in required.",
    icon: QrCode,
    accent: "text-emerald-400 bg-emerald-500/15 ring-emerald-500/30",
  },
  {
    step: "3",
    title: "Add & Vote Live",
    description:
      "Search YouTube, paste links, or add song dedications. The highest-voted track automatically plays next.",
    icon: ThumbsUp,
    accent: "text-amber-400 bg-amber-500/15 ring-amber-500/30",
  },
  {
    step: "4",
    title: "Sing & Save History",
    description:
      "Follow synced karaoke lyrics, open TV Party Display, and export your Party Wrapped playlist to YouTube.",
    icon: Sparkles,
    accent: "text-fuchsia-400 bg-fuchsia-500/15 ring-fuchsia-500/30",
  },
];

export default function HomePage() {
  const router = useRouter();
  const [roomName, setRoomName] = useState("");
  const [hostNickname, setHostNickname] = useState("");
  const [passcode, setPasscode] = useState("");
  const [moodPresetId, setMoodPresetId] = useState<string>("");
  const [joinCode, setJoinCode] = useState("");
  const [guestNickname, setGuestNickname] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [recentRooms, setRecentRooms] = useState<RecentRoomEntry[]>([]);
  const [roomMeta, setRoomMeta] = useState<Record<string, RoomMeta>>({});
  const [stats, setStats] = useState<GlobalStats>({
    activeRooms: 0,
    onlineListeners: 0,
    totalRooms: 0,
    songsPlayed: 0,
    availablePlaylists: MOOD_PRESETS.length,
  });
  const [showActiveRooms, setShowActiveRooms] = useState(false);
  const [activeRoomsList, setActiveRoomsList] = useState<ActiveRoomSummary[]>([]);
  const [loadingActiveRooms, setLoadingActiveRooms] = useState(false);
  const [songsTab, setSongsTab] = useState<"recent" | "favorites">("recent");
  const [recentSongs, setRecentSongs] = useState<RecentSongItem[]>([]);
  const [favoriteSongs, setFavoriteSongs] = useState<FavoriteSongItem[]>([]);
  const [showAllRecentRooms, setShowAllRecentRooms] = useState(false);
  const [showAllCommunityTracks, setShowAllCommunityTracks] = useState(false);

  async function handleToggleActiveRooms() {
    const nextOpen = !showActiveRooms;
    setShowActiveRooms(nextOpen);
    if (!nextOpen) return;
    setLoadingActiveRooms(true);
    try {
      const res = await fetch(`${SERVER_URL}/api/rooms`);
      if (res.ok) {
        const data = (await res.json()) as { rooms: ActiveRoomSummary[] };
        const rooms = data.rooms ?? [];
        setActiveRoomsList(rooms);
        setStats((prev) => ({ ...prev, activeRooms: rooms.length }));
      }
    } catch {
      // Ignore fetch errors
    } finally {
      setLoadingActiveRooms(false);
    }
  }

  useEffect(() => {
    let cancelled = false;

    fetch(`${SERVER_URL}/api/stats`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: GlobalStats | null) => {
        if (!cancelled && data) setStats(data);
      })
      .catch(() => {
        // Keep default stats if server is starting up
      });

    fetch(`${SERVER_URL}/api/songs/highlights`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { recent?: RecentSongItem[]; favorites?: FavoriteSongItem[] } | null) => {
        if (!cancelled && data) {
          setRecentSongs(data.recent ?? []);
          setFavoriteSongs(data.favorites ?? []);
        }
      })
      .catch(() => {
        // Ignore if server is unavailable
      });

    const savedGlobalNick = localStorage.getItem("vq_global_nick");
    if (savedGlobalNick) {
      setHostNickname(savedGlobalNick);
      setGuestNickname(savedGlobalNick);
    }

    const saved = getRecentRooms();
    setRecentRooms(saved);

    if (saved.length > 0) {
      Promise.all(
        saved.map(async (entry) => {
          try {
            const res = await fetch(`${SERVER_URL}/api/rooms/${encodeURIComponent(entry.code)}`);
            if (!res.ok) return null;
            const data = (await res.json()) as {
              room: { status: "ACTIVE" | "ENDED" };
              playedCount?: number;
              queueLength?: number;
            };
            return [
              entry.code,
              {
                status: data.room.status,
                playedCount: data.playedCount ?? 0,
                queueLength: data.queueLength ?? 0,
              },
            ] as const;
          } catch {
            return null;
          }
        })
      ).then((pairs) => {
        if (cancelled) return;
        const next: Record<string, RoomMeta> = {};
        for (const pair of pairs) {
          if (pair) next[pair[0]] = pair[1];
        }
        setRoomMeta(next);
      });
    }

    return () => {
      cancelled = true;
    };
  }, []);

  async function handleCreateRoom(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch(`${SERVER_URL}/api/rooms`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomName: roomName || "Friday Night Mix",
          hostNickname: hostNickname || "Host",
          passcode: passcode.trim() || undefined,
          moodPresetId: moodPresetId || undefined,
        }),
      });
      if (!res.ok) throw new Error("Failed to create room");
      const data = (await res.json()) as {
        room: { code: string; name: string };
        host: { nickname: string };
        hostToken: string;
      };
      localStorage.setItem(`vq_token_${data.room.code}`, data.hostToken);
      localStorage.setItem(`vq_nick_${data.room.code}`, data.host.nickname);
      localStorage.setItem("vq_global_nick", data.host.nickname);
      saveRecentRoom({ code: data.room.code, name: data.room.name, role: "ADMIN" });
      router.push(`/room/${data.room.code}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not reach server");
    } finally {
      setLoading(false);
    }
  }

  function handleJoinRoom(e: React.FormEvent) {
    e.preventDefault();
    const code = joinCode.trim().toUpperCase();
    if (!code) {
      setError("Enter a room code to join");
      return;
    }
    if (guestNickname.trim()) {
      localStorage.setItem(`vq_nick_${code}`, guestNickname.trim());
      localStorage.setItem("vq_global_nick", guestNickname.trim());
    }
    router.push(`/room/${code}`);
  }

  function handleRemoveRecent(code: string) {
    setRecentRooms(removeRecentRoom(code));
  }

  const visibleRecentRooms = showAllRecentRooms ? recentRooms : recentRooms.slice(0, 3);
  const activeCommunityList = songsTab === "recent" ? recentSongs : favoriteSongs;
  const visibleRecentSongs = showAllCommunityTracks ? recentSongs : recentSongs.slice(0, 4);
  const visibleFavoriteSongs = showAllCommunityTracks ? favoriteSongs : favoriteSongs.slice(0, 4);

  return (
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col items-center px-3.5 py-6 sm:px-4 sm:py-12">
      {/* Hero */}
      <div className="mb-6 max-w-2xl text-center sm:mb-8">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-violet-600/20 text-violet-400 ring-1 ring-violet-500/40 sm:mb-4 sm:h-14 sm:w-14">
          <Music2 className="h-6 w-6 sm:h-7 sm:w-7" />
        </div>
        <h1 className="text-3xl font-bold tracking-tight sm:text-5xl">VibeQueue</h1>
        <p className="mt-2 text-sm text-zinc-300 sm:mt-3 sm:text-base">
          The zero-friction collaborative YouTube jukebox for parties, road trips, and hangouts.
        </p>
        <p className="mt-1.5 hidden text-sm text-zinc-500 sm:block">
          No more passing the aux cord—everyone queues tracks from their own phone and votes on what
          plays next in real time.
        </p>
      </div>

      {/* Live App Stats */}
      <section
        className={`${showActiveRooms ? "mb-4" : "mb-6 sm:mb-8"} grid w-full max-w-3xl grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3`}
      >
        <button
          type="button"
          onClick={handleToggleActiveRooms}
          className={`rounded-2xl border p-3 text-center transition sm:p-4 ${
            showActiveRooms
              ? "border-emerald-500/60 bg-emerald-500/10 ring-1 ring-emerald-500/30"
              : "border-zinc-800 bg-zinc-900/60 hover:border-emerald-500/40 hover:bg-zinc-900"
          }`}
          title="Click to view all active rooms"
        >
          <div className="mx-auto mb-1 flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400 sm:mb-1.5 sm:h-8 sm:w-8">
            <Activity className="h-4 w-4" />
          </div>
          <p className="font-mono text-xl font-bold text-white sm:text-2xl">{stats.activeRooms}</p>
          <p className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-zinc-400 sm:text-xs">
            <span>Active Rooms</span>
            {showActiveRooms ? (
              <ChevronUp className="h-3.5 w-3.5 text-emerald-400" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 text-zinc-500" />
            )}
          </p>
        </button>

        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-3 text-center sm:p-4">
          <div className="mx-auto mb-1 flex h-7 w-7 items-center justify-center rounded-lg bg-violet-500/15 text-violet-400 sm:mb-1.5 sm:h-8 sm:w-8">
            <Disc3 className="h-4 w-4" />
          </div>
          <p className="font-mono text-xl font-bold text-white sm:text-2xl">{stats.songsPlayed}</p>
          <p className="text-[11px] text-zinc-400 sm:text-xs">Songs Played</p>
        </div>

        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-3 text-center sm:p-4">
          <div className="mx-auto mb-1 flex h-7 w-7 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400 sm:mb-1.5 sm:h-8 sm:w-8">
            <ListMusic className="h-4 w-4" />
          </div>
          <p className="font-mono text-xl font-bold text-white sm:text-2xl">{stats.availablePlaylists}</p>
          <p className="text-[11px] text-zinc-400 sm:text-xs">Starter Playlists</p>
        </div>

        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-3 text-center sm:p-4">
          <div className="mx-auto mb-1 flex h-7 w-7 items-center justify-center rounded-lg bg-fuchsia-500/15 text-fuchsia-400 sm:mb-1.5 sm:h-8 sm:w-8">
            <Users className="h-4 w-4" />
          </div>
          <p className="font-mono text-xl font-bold text-white sm:text-2xl">{stats.onlineListeners}</p>
          <p className="text-[11px] text-zinc-400 sm:text-xs">Listeners Online</p>
        </div>
      </section>

      {/* Expandable Active Rooms List */}
      {showActiveRooms && (
        <section className="mb-8 w-full max-w-3xl rounded-2xl border border-emerald-500/30 bg-zinc-900/80 p-4">
          <div className="mb-3 flex items-center justify-between">
            <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-400">
              <Activity className="h-3.5 w-3.5" /> Live Active Rooms ({activeRoomsList.length})
            </p>
            <button
              type="button"
              onClick={() => setShowActiveRooms(false)}
              className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white"
              aria-label="Close active rooms"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {loadingActiveRooms ? (
            <p className="py-4 text-center text-xs text-zinc-400">Loading active rooms...</p>
          ) : activeRoomsList.length === 0 ? (
            <p className="py-4 text-center text-xs text-zinc-500">
              No active rooms right now — create one below to get the party started!
            </p>
          ) : (
            <ul className="space-y-2">
              {activeRoomsList.map((r) => (
                <li
                  key={r.code}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/70 px-3.5 py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-sm font-semibold text-zinc-100">{r.name}</p>
                      <span className="font-mono text-xs text-violet-400">{r.code}</span>
                      {r.hasPasscode && (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                          <KeyRound className="h-2.5 w-2.5" /> Private
                        </span>
                      )}
                      {r.keepActive && (
                        <span className="rounded-full bg-sky-500/15 px-2 py-0.5 text-[10px] font-semibold text-sky-300">
                          Always On
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 truncate text-xs text-zinc-400">
                      {r.onlineCount} online · {r.queueLength} queued
                      {r.nowPlayingTitle ? ` · Playing: ${r.nowPlayingTitle}` : ""}
                    </p>
                  </div>
                  <Link
                    href={`/room/${r.code}`}
                    className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-500"
                  >
                    Join
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {error && (
        <div className="mb-6 w-full max-w-3xl rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      {/* Create & Join Forms */}
      <div className="grid w-full max-w-3xl gap-6 md:grid-cols-2">
        <form
          onSubmit={handleCreateRoom}
          className="flex flex-col gap-4 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-6"
        >
          <div className="flex items-center gap-2 text-lg font-semibold">
            <Radio className="h-5 w-5 text-violet-400" />
            <span>Host a Room</span>
          </div>
          <input
            type="text"
            placeholder="Room name (e.g. Road Trip)"
            value={roomName}
            onChange={(e) => setRoomName(e.target.value)}
            className="rounded-xl border border-zinc-700 bg-zinc-950 px-3.5 py-2.5 text-sm outline-none focus:border-violet-500"
          />
          <input
            type="text"
            placeholder="Your nickname"
            value={hostNickname}
            onChange={(e) => setHostNickname(e.target.value)}
            className="rounded-xl border border-zinc-700 bg-zinc-950 px-3.5 py-2.5 text-sm outline-none focus:border-violet-500"
          />
          <div className="relative">
            <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              placeholder="Optional 4-digit PIN (private room)"
              value={passcode}
              onChange={(e) => setPasscode(e.target.value.replace(/\s+/g, ""))}
              className="w-full rounded-xl border border-zinc-700 bg-zinc-950 py-2.5 pl-10 pr-3.5 text-sm outline-none focus:border-violet-500"
            />
          </div>
          <div>
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              Quick-Add Starter Playlist (Optional)
            </p>
            <div className="flex flex-wrap gap-1.5">
              {MOOD_PRESETS.map((preset) => {
                const selected = moodPresetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setMoodPresetId(selected ? "" : preset.id)}
                    className={`rounded-full px-2.5 py-1 text-xs font-medium transition ${
                      selected
                        ? "bg-violet-600 text-white ring-1 ring-violet-400"
                        : "bg-zinc-950 text-zinc-300 ring-1 ring-zinc-800 hover:bg-zinc-800"
                    }`}
                    title={preset.description}
                  >
                    {preset.emoji} {preset.name}
                  </button>
                );
              })}
            </div>
          </div>
          <button
            type="submit"
            disabled={loading}
            className="mt-auto rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-violet-500 disabled:opacity-50"
          >
            {loading ? "Creating..." : "Create Room"}
          </button>
        </form>

        <form
          onSubmit={handleJoinRoom}
          className="flex flex-col gap-4 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-6"
        >
          <div className="flex items-center gap-2 text-lg font-semibold">
            <Users className="h-5 w-5 text-emerald-400" />
            <span>Join a Room</span>
          </div>
          <input
            type="text"
            placeholder="Room code (e.g. VIBE-4821)"
            value={joinCode}
            onChange={(e) => setJoinCode(e.target.value)}
            className="rounded-xl border border-zinc-700 bg-zinc-950 px-3.5 py-2.5 text-sm uppercase outline-none focus:border-emerald-500"
          />
          <input
            type="text"
            placeholder="Your nickname"
            value={guestNickname}
            onChange={(e) => setGuestNickname(e.target.value)}
            className="rounded-xl border border-zinc-700 bg-zinc-950 px-3.5 py-2.5 text-sm outline-none focus:border-emerald-500"
          />
          <p className="text-xs leading-relaxed text-zinc-500">
            Have a QR code or invite link? Scanning or opening it takes you straight into the room
            without needing to type a code.
          </p>
          <button
            type="submit"
            className="mt-auto rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-500"
          >
            Join Room
          </button>
        </form>
      </div>

      {/* Recent Parties & Saved Playlist History (No Sign-In Needed) */}
      {recentRooms.length > 0 && (
        <section className="mt-8 w-full max-w-3xl rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:mt-10 sm:p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
              <History className="h-4 w-4 text-violet-400" />
              <span>Recent Parties ({recentRooms.length})</span>
            </div>
            {recentRooms.length > 3 && (
              <button
                type="button"
                onClick={() => setShowAllRecentRooms((v) => !v)}
                className="text-xs font-medium text-violet-400 hover:text-violet-300"
              >
                {showAllRecentRooms ? "Show less" : `View all (${recentRooms.length})`}
              </button>
            )}
          </div>
          <ul className="space-y-2.5">
            {visibleRecentRooms.map((entry) => {
              const meta = roomMeta[entry.code];
              const isActive = meta ? meta.status === "ACTIVE" : true;
              return (
                <li
                  key={entry.code}
                  className="flex flex-col gap-2.5 rounded-xl border border-zinc-800/90 bg-zinc-950/60 p-3 sm:flex-row sm:items-center sm:justify-between sm:px-4 sm:py-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2 sm:justify-start">
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5 sm:gap-2">
                        <p className="break-words text-sm font-semibold text-zinc-100">
                          {entry.name}
                        </p>
                        <span className="font-mono text-xs text-violet-400">{entry.code}</span>
                        {meta && (
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                              isActive
                                ? "bg-emerald-500/15 text-emerald-300"
                                : "bg-zinc-800 text-zinc-400"
                            }`}
                          >
                            {meta.status}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveRecent(entry.code)}
                        className="shrink-0 rounded-lg p-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200 sm:hidden"
                        title="Remove from recent list"
                        aria-label={`Remove ${entry.name}`}
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-500">
                      <span>{entry.role === "ADMIN" ? "Host" : "Guest"}</span>
                      {meta && (
                        <span>
                          · {meta.playedCount} played
                          {meta.queueLength > 0 ? `, ${meta.queueLength} queued` : ""}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1">
                        · <Clock className="h-3 w-3" />
                        {new Date(entry.lastVisitedAt).toLocaleDateString()}
                      </span>
                    </p>
                  </div>

                  <div className="flex items-center gap-2 border-t border-zinc-800/70 pt-2.5 sm:border-t-0 sm:pt-0">
                    {isActive && (
                      <Link
                        href={`/room/${entry.code}`}
                        className="flex flex-1 items-center justify-center rounded-lg bg-emerald-600/20 px-3 py-1.5 text-xs font-semibold text-emerald-300 ring-1 ring-emerald-500/30 transition hover:bg-emerald-600 hover:text-white sm:flex-none"
                      >
                        Rejoin
                      </Link>
                    )}
                    <Link
                      href={`/room/${entry.code}/wrapped`}
                      className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-violet-600/20 px-3 py-1.5 text-xs font-semibold text-violet-300 ring-1 ring-violet-500/30 transition hover:bg-violet-600 hover:text-white sm:flex-none"
                    >
                      <Sparkles className="h-3.5 w-3.5" /> History
                    </Link>
                    <button
                      type="button"
                      onClick={() => handleRemoveRecent(entry.code)}
                      className="hidden rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200 sm:inline-flex"
                      title="Remove from recent list"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* Recent Songs Played & Favourite Songs Tabs */}
      {(recentSongs.length > 0 || favoriteSongs.length > 0) && (
        <section className="mt-8 w-full max-w-3xl rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:mt-10 sm:p-5">
          <div className="mb-3.5 flex flex-col gap-2.5 sm:mb-4 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Community Tracks
            </h2>
            <div className="grid grid-cols-2 rounded-xl bg-zinc-950 p-1 ring-1 ring-zinc-800 sm:flex">
              <button
                type="button"
                onClick={() => setSongsTab("recent")}
                className={`flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  songsTab === "recent"
                    ? "bg-violet-600 text-white"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                <Clock className="h-3.5 w-3.5" />
                <span>Recent</span>
                <span className="font-mono text-[10px] opacity-80">({recentSongs.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setSongsTab("favorites")}
                className={`flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  songsTab === "favorites"
                    ? "bg-amber-500 text-zinc-950"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                <Flame className="h-3.5 w-3.5" />
                <span>Favourites</span>
                <span className="font-mono text-[10px] opacity-80">({favoriteSongs.length})</span>
              </button>
            </div>
          </div>

          {songsTab === "recent" ? (
            <ul className="grid gap-2 sm:grid-cols-2 sm:gap-2.5">
              {visibleRecentSongs.map((song, idx) => (
                <li
                  key={`${song.youtubeVideoId}-${song.playedAt}-${idx}`}
                  className="flex items-start gap-2.5 rounded-xl border border-zinc-800/90 bg-zinc-950/60 p-2.5 sm:items-center sm:gap-3"
                >
                  <img
                    src={song.thumbnailUrl}
                    alt={song.title}
                    className="h-11 w-16 shrink-0 rounded-lg object-cover sm:h-12 sm:w-20"
                  />
                  <div className="min-w-0 flex-1">
                    <a
                      href={`https://www.youtube.com/watch?v=${song.youtubeVideoId}`}
                      target="_blank"
                      rel="noreferrer"
                      className="line-clamp-2 text-xs font-medium leading-snug text-zinc-100 hover:text-violet-400 sm:text-sm"
                    >
                      {song.title}
                    </a>
                    <p className="mt-0.5 truncate text-[11px] text-zinc-400 sm:text-xs">
                      {song.channelName} · {song.addedByNickname}
                    </p>
                    <p className="mt-0.5 truncate text-[11px] text-zinc-500">
                      in{" "}
                      <Link
                        href={`/room/${song.roomCode}/wrapped`}
                        className="text-violet-400 hover:underline"
                      >
                        {song.roomName}
                      </Link>
                    </p>
                  </div>
                  <a
                    href={`https://www.youtube.com/watch?v=${song.youtubeVideoId}`}
                    target="_blank"
                    rel="noreferrer"
                    className="shrink-0 rounded-lg p-1 text-zinc-500 hover:bg-zinc-800 hover:text-violet-400"
                    title="Open on YouTube"
                    aria-label={`Open ${song.title} on YouTube`}
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <ul className="grid gap-2 sm:grid-cols-2 sm:gap-2.5">
              {visibleFavoriteSongs.map((song, idx) => (
                <li
                  key={song.youtubeVideoId}
                  className="flex items-start gap-2.5 rounded-xl border border-zinc-800/90 bg-zinc-950/60 p-2.5 sm:items-center sm:gap-3"
                >
                  <span className="mt-1 w-5 shrink-0 text-center font-mono text-xs font-bold text-amber-400 sm:mt-0">
                    #{idx + 1}
                  </span>
                  <img
                    src={song.thumbnailUrl}
                    alt={song.title}
                    className="h-11 w-16 shrink-0 rounded-lg object-cover sm:h-12 sm:w-20"
                  />
                  <div className="min-w-0 flex-1">
                    <a
                      href={`https://www.youtube.com/watch?v=${song.youtubeVideoId}`}
                      target="_blank"
                      rel="noreferrer"
                      className="line-clamp-2 text-xs font-medium leading-snug text-zinc-100 hover:text-violet-400 sm:text-sm"
                    >
                      {song.title}
                    </a>
                    <p className="mt-0.5 truncate text-[11px] text-zinc-400 sm:text-xs">
                      {song.channelName}
                    </p>
                    <p className="mt-0.5 text-[11px] text-amber-300">
                      {song.totalVotes} {Math.abs(song.totalVotes) === 1 ? "vote" : "votes"} ·{" "}
                      {song.playCount} {song.playCount === 1 ? "play" : "plays"}
                    </p>
                  </div>
                  <a
                    href={`https://www.youtube.com/watch?v=${song.youtubeVideoId}`}
                    target="_blank"
                    rel="noreferrer"
                    className="shrink-0 rounded-lg p-1 text-zinc-500 hover:bg-zinc-800 hover:text-violet-400"
                    title="Open on YouTube"
                    aria-label={`Open ${song.title} on YouTube`}
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </li>
              ))}
            </ul>
          )}

          {activeCommunityList.length > 4 && (
            <button
              type="button"
              onClick={() => setShowAllCommunityTracks((v) => !v)}
              className="mt-3 flex w-full items-center justify-center gap-1 rounded-xl border border-zinc-800 bg-zinc-950/60 py-2 text-xs font-medium text-zinc-300 transition hover:bg-zinc-800 hover:text-white"
            >
              {showAllCommunityTracks ? (
                <>
                  Show less <ChevronUp className="h-3.5 w-3.5" />
                </>
              ) : (
                <>
                  Show all {activeCommunityList.length} tracks <ChevronDown className="h-3.5 w-3.5" />
                </>
              )}
            </button>
          )}
        </section>
      )}

      {/* Simple How-It-Works Guide */}
      <section className="mt-12 w-full max-w-4xl">
        <div className="mb-5 text-center">
          <p className="text-xs font-semibold uppercase tracking-widest text-violet-400">
            Quick Guide
          </p>
          <h2 className="mt-1 text-2xl font-bold">How VibeQueue Works</h2>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {HOW_IT_WORKS_STEPS.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.step}
                className="flex flex-col rounded-2xl border border-zinc-800/90 bg-zinc-900/50 p-5"
              >
                <div className="mb-3 flex items-center justify-between">
                  <span
                    className={`flex h-9 w-9 items-center justify-center rounded-xl ring-1 ${item.accent}`}
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="font-mono text-xs font-semibold text-zinc-600">
                    0{item.step}
                  </span>
                </div>
                <h3 className="text-sm font-semibold text-zinc-100">{item.title}</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">{item.description}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* About / Standout Features */}
      <section className="mt-10 w-full max-w-4xl rounded-2xl border border-zinc-800/80 bg-zinc-900/40 p-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="max-w-xl">
            <h2 className="text-base font-semibold text-zinc-100">Built for effortless group listening</h2>
            <p className="mt-1 text-xs leading-relaxed text-zinc-400">
              VibeQueue combines YouTube playback with real-time crowd voting, automatic non-music
              intro skipping, synced karaoke lyrics, and Auto-DJ so the playlist never stalls.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 text-xs text-zinc-300">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-zinc-950 px-3 py-1.5 ring-1 ring-zinc-800">
              <Scissors className="h-3.5 w-3.5 text-emerald-400" /> SponsorBlock Auto-Trim
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-zinc-950 px-3 py-1.5 ring-1 ring-zinc-800">
              <Mic2 className="h-3.5 w-3.5 text-violet-400" /> Synced Karaoke Lyrics
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-zinc-950 px-3 py-1.5 ring-1 ring-zinc-800">
              <Headphones className="h-3.5 w-3.5 text-fuchsia-400" /> Host &amp; Synced Modes
            </span>
          </div>
        </div>
      </section>
    </main>
  );
}
