"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  Activity,
  Clock,
  Disc3,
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
    }
    router.push(`/room/${code}`);
  }

  function handleRemoveRecent(code: string) {
    setRecentRooms(removeRecentRoom(code));
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col items-center px-4 py-12">
      {/* Hero */}
      <div className="mb-8 max-w-2xl text-center">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-violet-600/20 text-violet-400 ring-1 ring-violet-500/40">
          <Music2 className="h-7 w-7" />
        </div>
        <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">VibeQueue</h1>
        <p className="mt-3 text-base text-zinc-300">
          The zero-friction collaborative YouTube jukebox for parties, road trips, offices, and
          remote hangouts.
        </p>
        <p className="mt-1.5 text-sm text-zinc-500">
          No more passing the aux cord—everyone queues tracks from their own phone and votes on what
          plays next in real time.
        </p>
      </div>

      {/* Live App Stats */}
      <section className="mb-8 grid w-full max-w-3xl grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 text-center">
          <div className="mx-auto mb-1.5 flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400">
            <Activity className="h-4 w-4" />
          </div>
          <p className="font-mono text-2xl font-bold text-white">{stats.activeRooms}</p>
          <p className="text-xs text-zinc-400">Active Rooms</p>
        </div>

        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 text-center">
          <div className="mx-auto mb-1.5 flex h-8 w-8 items-center justify-center rounded-lg bg-violet-500/15 text-violet-400">
            <Disc3 className="h-4 w-4" />
          </div>
          <p className="font-mono text-2xl font-bold text-white">{stats.songsPlayed}</p>
          <p className="text-xs text-zinc-400">Songs Played</p>
        </div>

        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 text-center">
          <div className="mx-auto mb-1.5 flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400">
            <ListMusic className="h-4 w-4" />
          </div>
          <p className="font-mono text-2xl font-bold text-white">{stats.availablePlaylists}</p>
          <p className="text-xs text-zinc-400">Starter Playlists</p>
        </div>

        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 text-center">
          <div className="mx-auto mb-1.5 flex h-8 w-8 items-center justify-center rounded-lg bg-fuchsia-500/15 text-fuchsia-400">
            <Users className="h-4 w-4" />
          </div>
          <p className="font-mono text-2xl font-bold text-white">{stats.onlineListeners}</p>
          <p className="text-xs text-zinc-400">Listeners Online</p>
        </div>
      </section>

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
        <section className="mt-10 w-full max-w-3xl">
          <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
            <History className="h-4 w-4 text-violet-400" />
            <span>Recent Parties &amp; Saved History</span>
          </div>
          <ul className="space-y-2">
            {recentRooms.map((entry) => {
              const meta = roomMeta[entry.code];
              const isActive = meta ? meta.status === "ACTIVE" : true;
              return (
                <li
                  key={entry.code}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-900/60 px-4 py-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="truncate text-sm font-semibold text-zinc-100">{entry.name}</p>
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
                    <p className="mt-0.5 flex items-center gap-2 text-xs text-zinc-500">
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

                  <div className="flex items-center gap-2">
                    {isActive && (
                      <Link
                        href={`/room/${entry.code}`}
                        className="rounded-lg bg-emerald-600/20 px-3 py-1.5 text-xs font-semibold text-emerald-300 ring-1 ring-emerald-500/30 transition hover:bg-emerald-600 hover:text-white"
                      >
                        Rejoin
                      </Link>
                    )}
                    <Link
                      href={`/room/${entry.code}/wrapped`}
                      className="flex items-center gap-1 rounded-lg bg-violet-600/20 px-3 py-1.5 text-xs font-semibold text-violet-300 ring-1 ring-violet-500/30 transition hover:bg-violet-600 hover:text-white"
                    >
                      <Sparkles className="h-3.5 w-3.5" /> History
                    </Link>
                    <button
                      type="button"
                      onClick={() => handleRemoveRecent(entry.code)}
                      className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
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
