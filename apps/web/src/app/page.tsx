"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  Activity,
  AlertCircle,
  ArrowRight,
  Bot,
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
  Loader2,
  MessageCircle,
  Mic2,
  Music2,
  Plus,
  QrCode,
  Radio,
  RefreshCw,
  Repeat,
  Scissors,
  Smartphone,
  Sparkles,
  ThumbsUp,
  Tv,
  UserRound,
  Users,
  X,
} from "lucide-react";
import { MOOD_PRESETS, type OwnedRoomSummary } from "@vibequeue/shared";
import { AccountModal } from "@/components/AccountModal";
import { accountFetch, authHeaders, useAccount } from "@/lib/account";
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
  isPersonal?: boolean;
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

const FEATURES = [
  {
    title: "Personal Playlist Rooms",
    description:
      "Create an unlisted room with a custom code (like ROBO-CHILL) that loops your songs endlessly across devices.",
    icon: Repeat,
    accent: "text-emerald-400 bg-emerald-500/15 ring-emerald-500/30",
  },
  {
    title: "Live Crowd Voting",
    description: "Classic upvotes/downvotes or Vibe Tokens to super-boost your favourite track to #2.",
    icon: ThumbsUp,
    accent: "text-amber-400 bg-amber-500/15 ring-amber-500/30",
  },
  {
    title: "Synced Karaoke Lyrics",
    description: "Follow real-time line-by-line synced lyrics right beside the player or on TV Mode.",
    icon: Mic2,
    accent: "text-violet-400 bg-violet-500/15 ring-violet-500/30",
  },
  {
    title: "Auto-DJ Filler",
    description: "Never let the party go silent—Auto-DJ queues vibe-matched songs when Up Next empties.",
    icon: Bot,
    accent: "text-emerald-400 bg-emerald-500/15 ring-emerald-500/30",
  },
  {
    title: "SponsorBlock Auto-Trim",
    description: "Automatically skips non-music intros, talking, and long outros on YouTube videos.",
    icon: Scissors,
    accent: "text-sky-400 bg-sky-500/15 ring-sky-500/30",
  },
  {
    title: "Host & Synced Modes",
    description: "Play on one room speaker or listen together in sync on everyone's own phone.",
    icon: Headphones,
    accent: "text-fuchsia-400 bg-fuchsia-500/15 ring-fuchsia-500/30",
  },
  {
    title: "TV Party Display",
    description: "Zero-scroll big-screen TV view with live QR code, Up Next ticker, and karaoke split.",
    icon: Tv,
    accent: "text-rose-400 bg-rose-500/15 ring-rose-500/30",
  },
  {
    title: "Live Chat & Dedications",
    description: "Drop floating emoji reactions, room chat messages, and song shoutouts in real time.",
    icon: MessageCircle,
    accent: "text-indigo-400 bg-indigo-500/15 ring-indigo-500/30",
  },
  {
    title: "Party Wrapped & Export",
    description: "Save every room's playlist history with 1-click anonymous export to YouTube.",
    icon: Sparkles,
    accent: "text-teal-400 bg-teal-500/15 ring-teal-500/30",
  },
];

const HOW_IT_WORKS_STEPS = [
  {
    step: "1",
    title: "Create a Room or Personal Playlist",
    description:
      "Start a public Party Room or an unlisted Personal Playlist with a memorable custom code, auto-loop, and optional PIN.",
    icon: Radio,
    accent: "text-violet-400 bg-violet-500/15 ring-violet-500/30",
  },
  {
    step: "2",
    title: "Share Code or QR",
    description: "Friends scan the QR or type the room name/code on their phone—zero sign-in required.",
    icon: QrCode,
    accent: "text-emerald-400 bg-emerald-500/15 ring-emerald-500/30",
  },
  {
    step: "3",
    title: "Queue & Vote Live",
    description: "Search YouTube or paste links. The highest-voted track automatically moves to #2.",
    icon: ThumbsUp,
    accent: "text-amber-400 bg-amber-500/15 ring-amber-500/30",
  },
  {
    step: "4",
    title: "Sing & Save History",
    description: "Follow synced lyrics, open TV Display, and export your Party Wrapped playlist anytime.",
    icon: Sparkles,
    accent: "text-fuchsia-400 bg-fuchsia-500/15 ring-fuchsia-500/30",
  },
];

export default function HomePage() {
  const router = useRouter();
  const account = useAccount();
  const accountId = account?.id ?? null;
  const [showAccount, setShowAccount] = useState(false);
  const closeAccount = useCallback(() => setShowAccount(false), []);
  const [ownedRooms, setOwnedRooms] = useState<OwnedRoomSummary[]>([]);

  useEffect(() => {
    setOwnedRooms([]);
    if (!accountId) return;
    let cancelled = false;
    accountFetch<{ rooms: OwnedRoomSummary[] }>("/api/me/rooms")
      .then((data) => {
        if (!cancelled) setOwnedRooms(data.rooms);
      })
      .catch(() => {
        // The rest of the page works without this list
      });
    return () => {
      cancelled = true;
    };
  }, [accountId]);

  // Create room modal state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [roomType, setRoomType] = useState<"party" | "personal">("party");
  const [roomName, setRoomName] = useState("");
  const [customCode, setCustomCode] = useState("");
  const [hostNickname, setHostNickname] = useState("");
  const [passcode, setPasscode] = useState("");
  const [moodPresetId, setMoodPresetId] = useState<string>("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Join room state (supports room name OR room code with validation)
  const [joinQuery, setJoinQuery] = useState("");
  const [joining, setJoining] = useState(false);
  const [joinFeedback, setJoinFeedback] = useState<{
    message: string;
    endedRoomCode?: string;
  } | null>(null);

  // Live data
  const [stats, setStats] = useState<GlobalStats>({
    activeRooms: 0,
    onlineListeners: 0,
    totalRooms: 0,
    songsPlayed: 0,
    availablePlaylists: MOOD_PRESETS.length,
  });
  const [activeRoomsList, setActiveRoomsList] = useState<ActiveRoomSummary[]>([]);
  const [loadingActiveRooms, setLoadingActiveRooms] = useState(true);
  const [recentRooms, setRecentRooms] = useState<RecentRoomEntry[]>([]);
  const [roomMeta, setRoomMeta] = useState<Record<string, RoomMeta>>({});
  const [songsTab, setSongsTab] = useState<"recent" | "favorites">("recent");
  const [recentSongs, setRecentSongs] = useState<RecentSongItem[]>([]);
  const [favoriteSongs, setFavoriteSongs] = useState<FavoriteSongItem[]>([]);
  const [showAllRecentRooms, setShowAllRecentRooms] = useState(false);
  const [showAllCommunityTracks, setShowAllCommunityTracks] = useState(false);

  const loadActiveRooms = useCallback(async () => {
    setLoadingActiveRooms(true);
    try {
      const res = await fetch(`${SERVER_URL}/api/rooms`);
      if (res.ok) {
        const data = (await res.json()) as { rooms?: ActiveRoomSummary[] };
        const rooms = data.rooms ?? [];
        setActiveRoomsList(rooms);
        setStats((prev) => ({ ...prev, activeRooms: rooms.length }));
      }
    } catch {
      // Server may still be waking up
    } finally {
      setLoadingActiveRooms(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    void loadActiveRooms();

    fetch(`${SERVER_URL}/api/stats`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: GlobalStats | null) => {
        if (!cancelled && data) setStats(data);
      })
      .catch(() => {
        // Keep defaults if server is starting up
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
        // Ignore if unavailable
      });

    const savedGlobalNick = localStorage.getItem("vq_global_nick");
    if (savedGlobalNick) {
      setHostNickname(savedGlobalNick);
    }

    const saved = getRecentRooms();
    setRecentRooms(saved);

    if (saved.length > 0) {
      const codesParam = saved.map((e) => e.code).join(",");
      fetch(`${SERVER_URL}/api/rooms/meta?codes=${encodeURIComponent(codesParam)}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { meta?: Record<string, RoomMeta> } | null) => {
          if (!cancelled && data?.meta) {
            setRoomMeta(data.meta);
          }
        })
        .catch(() => {
          // Ignore if server is unavailable
        });
    }

    return () => {
      cancelled = true;
    };
  }, [loadActiveRooms]);

  // Close Create Room modal on Escape
  useEffect(() => {
    if (!showCreateModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setShowCreateModal(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showCreateModal]);

  async function handleCreateRoom(e: React.FormEvent) {
    e.preventDefault();
    setCreateError(null);
    setCreating(true);
    try {
      const res = await fetch(`${SERVER_URL}/api/rooms`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({
          roomName: roomName.trim() || (roomType === "personal" ? "My Playlist" : "SongSangai Mix"),
          hostNickname: hostNickname.trim() || "Host",
          passcode: passcode.trim() || undefined,
          moodPresetId: moodPresetId || undefined,
          customCode: customCode.trim() || undefined,
          isPersonal: roomType === "personal",
        }),
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(errBody?.error || "Failed to create room. Please try again.");
      }
      const data = (await res.json()) as {
        room: { code: string; name: string };
        host: { nickname: string };
        hostToken: string;
      };
      localStorage.setItem(`vq_token_${data.room.code}`, data.hostToken);
      localStorage.setItem(`vq_nick_${data.room.code}`, data.host.nickname);
      localStorage.setItem("vq_global_nick", data.host.nickname);
      saveRecentRoom({
        code: data.room.code,
        name: data.room.name,
        role: "ADMIN",
        isPersonal: roomType === "personal",
      });
      setShowCreateModal(false);
      router.push(`/room/${data.room.code}`);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : "Could not reach server");
    } finally {
      setCreating(false);
    }
  }

  async function handleJoinRoom(e: React.FormEvent) {
    e.preventDefault();
    const raw = joinQuery.trim();
    if (!raw) {
      setJoinFeedback({ message: "Please enter a room name or room code to join." });
      return;
    }

    setJoining(true);
    setJoinFeedback(null);

    try {
      const normalized = raw.toLowerCase();

      // 1. Check active rooms by exact code or room name (exact or partial match)
      let rooms = activeRoomsList;
      if (rooms.length === 0) {
        const listRes = await fetch(`${SERVER_URL}/api/rooms`);
        if (listRes.ok) {
          const data = (await listRes.json()) as { rooms?: ActiveRoomSummary[] };
          rooms = data.rooms ?? [];
          setActiveRoomsList(rooms);
        }
      }

      const matchedByCodeOrName =
        rooms.find((r) => r.code.toLowerCase() === normalized) ??
        rooms.find((r) => r.name.trim().toLowerCase() === normalized) ??
        rooms.find((r) => r.name.trim().toLowerCase().includes(normalized));

      if (matchedByCodeOrName) {
        router.push(`/room/${matchedByCodeOrName.code}`);
        return;
      }

      // 2. Fallback: directly validate as a room code via GET /api/rooms/:code (catches unlisted/idle/ended rooms)
      const codeCandidate = raw.toUpperCase();
      const checkRes = await fetch(`${SERVER_URL}/api/rooms/${encodeURIComponent(codeCandidate)}`);
      if (checkRes.ok) {
        const data = (await checkRes.json()) as {
          room: { code: string; name: string; status: "ACTIVE" | "ENDED" };
        };
        if (data.room.status === "ENDED") {
          setJoinFeedback({
            message: `Room "${data.room.name}" (${data.room.code}) has already ended.`,
            endedRoomCode: data.room.code,
          });
          return;
        }
        router.push(`/room/${data.room.code}`);
        return;
      }

      if (checkRes.status === 404) {
        setJoinFeedback({
          message: `No room found matching "${raw}". Double-check the room name/code or pick a live room below.`,
        });
        return;
      }

      setJoinFeedback({ message: "Could not verify room right now. Please try again." });
    } catch {
      setJoinFeedback({ message: "Could not reach the server. Please check your connection." });
    } finally {
      setJoining(false);
    }
  }

  function handleRemoveRecent(code: string) {
    setRecentRooms(removeRecentRoom(code));
  }

  const personalRooms = recentRooms.filter(
    (entry) => entry.isPersonal || roomMeta[entry.code]?.isPersonal
  );
  const nonPersonalRecentRooms = recentRooms.filter(
    (entry) => !entry.isPersonal && !roomMeta[entry.code]?.isPersonal
  );
  const visibleRecentRooms = showAllRecentRooms
    ? nonPersonalRecentRooms
    : nonPersonalRecentRooms.slice(0, 3);
  const activeCommunityList = songsTab === "recent" ? recentSongs : favoriteSongs;
  const visibleRecentSongs = showAllCommunityTracks ? recentSongs : recentSongs.slice(0, 4);
  const visibleFavoriteSongs = showAllCommunityTracks ? favoriteSongs : favoriteSongs.slice(0, 4);

  function openCreateModal(mode: "party" | "personal") {
    setRoomType(mode);
    setCreateError(null);
    setShowCreateModal(true);
  }

  return (
    <main className="min-h-screen overflow-x-clip bg-zinc-950 text-zinc-100">
      {/* Full-Bleed Atmospheric Hero */}
      <section className="relative overflow-hidden border-b border-zinc-800/80">
        {/* Background Image + Gradient Scrim */}
        <div
          className="pointer-events-none absolute inset-0 bg-cover bg-center bg-no-repeat opacity-55"
          style={{ backgroundImage: "url('/hero-bg.jpg')" }}
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-zinc-950/75 via-zinc-950/80 to-zinc-950" />

        <div className="relative mx-auto flex max-w-5xl flex-col items-center px-4 pb-10 pt-5 sm:pb-14 sm:pt-7">
          {/* Compact Top Brand Bar */}
          <nav className="mb-8 flex w-full items-center justify-between sm:mb-12">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-600/25 text-violet-300 ring-1 ring-violet-500/40 backdrop-blur-sm">
                <Music2 className="h-5 w-5" />
              </div>
              <div className="leading-tight">
                <span className="text-base font-bold tracking-tight text-white">
                  Song<span className="text-violet-400">Sangai</span>
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <a
                href="#active-rooms"
                className="hidden items-center gap-1.5 rounded-full bg-zinc-900/80 px-3 py-1.5 text-xs font-medium text-zinc-300 ring-1 ring-zinc-700/80 backdrop-blur-sm transition hover:bg-zinc-800 sm:inline-flex"
              >
                <span className="h-2 w-2 rounded-full bg-emerald-400" />
                <span>{stats.activeRooms} Live</span>
              </a>
              <button
                type="button"
                onClick={() => setShowAccount(true)}
                className="inline-flex items-center gap-1.5 rounded-full bg-zinc-900/80 px-3 py-1.5 text-xs font-medium text-zinc-200 ring-1 ring-zinc-700/80 transition hover:bg-zinc-800"
              >
                <UserRound className="h-3.5 w-3.5 text-violet-400" />
                <span className="max-w-[90px] truncate">
                  {account ? account.displayName : "Sign in"}
                </span>
              </button>
              <button
                type="button"
                onClick={() => openCreateModal("party")}
                className="inline-flex items-center gap-1.5 rounded-full bg-violet-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-lg shadow-violet-600/25 transition hover:bg-violet-500"
              >
                <Plus className="h-3.5 w-3.5" /> Create Room
              </button>
            </div>
          </nav>

          {/* Hero Copy */}
          <div className="max-w-2xl text-center">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-violet-500/30 bg-violet-500/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-violet-300 backdrop-blur-sm">
              <Sparkles className="h-3 w-3" /> Listen Together on One Shared Queue
            </span>
            <h1 className="mt-4 text-4xl font-extrabold tracking-tight text-white sm:text-6xl">
              Song<span className="text-violet-400">Sangai</span>
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-zinc-300 sm:mt-4 sm:text-base">
              Play songs <em>sangai</em> (together) with friends—no passing the aux cord, no sign-in
              required. Create a live music room or personal playlist, queue YouTube tracks from any
              phone, vote live on what plays next, and sing along with synced karaoke lyrics.
            </p>
          </div>

          {/* Primary Action Bar: Create Room Button + Join by Room Name/Code */}
          <div className="mt-7 w-full max-w-2xl sm:mt-8">
            <div className="flex flex-col gap-2.5 rounded-2xl border border-zinc-800/90 bg-zinc-950/80 p-2.5 shadow-2xl backdrop-blur-md sm:flex-row sm:items-center">
              <button
                type="button"
                onClick={() => openCreateModal("party")}
                className="flex shrink-0 items-center justify-center gap-2 rounded-xl bg-violet-600 px-5 py-3 text-sm font-semibold text-white shadow-md shadow-violet-600/25 transition hover:bg-violet-500"
              >
                <Radio className="h-4 w-4" />
                <span>Create Room</span>
              </button>

              <div className="hidden h-7 w-px bg-zinc-800 sm:block" />

              <form onSubmit={handleJoinRoom} className="flex flex-1 gap-2">
                <input
                  type="text"
                  placeholder="Enter room name or code..."
                  value={joinQuery}
                  onChange={(e) => {
                    setJoinQuery(e.target.value);
                    if (joinFeedback) setJoinFeedback(null);
                  }}
                  className="min-w-0 flex-1 rounded-xl border border-zinc-800 bg-zinc-900/90 px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 outline-none focus:border-emerald-500"
                />
                <button
                  type="submit"
                  disabled={joining}
                  className="flex shrink-0 items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
                >
                  {joining ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <>
                      <span>Join</span>
                      <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </button>
              </form>
            </div>

            {joinFeedback && (
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200 backdrop-blur-sm">
                <span className="flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
                  <span>{joinFeedback.message}</span>
                </span>
                {joinFeedback.endedRoomCode && (
                  <Link
                    href={`/room/${joinFeedback.endedRoomCode}/wrapped`}
                    className="inline-flex items-center gap-1 rounded-lg bg-violet-600/25 px-2.5 py-1 font-semibold text-violet-200 ring-1 ring-violet-500/40 hover:bg-violet-600 hover:text-white"
                  >
                    <Sparkles className="h-3 w-3" /> View Party Wrapped
                  </Link>
                )}
              </div>
            )}
          </div>

          {/* Compact Live Stats */}
          <div className="mt-7 grid w-full max-w-2xl grid-cols-2 gap-2.5 sm:grid-cols-4">
            <a
              href="#active-rooms"
              className="rounded-xl border border-zinc-800/80 bg-zinc-900/85 p-3 text-center transition hover:border-emerald-500/40 sm:bg-zinc-900/65 sm:backdrop-blur-sm"
            >
              <p className="font-mono text-xl font-bold text-emerald-400">{stats.activeRooms}</p>
              <p className="mt-0.5 text-[11px] text-zinc-400">Active Rooms</p>
            </a>
            <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/85 p-3 text-center sm:bg-zinc-900/65 sm:backdrop-blur-sm">
              <p className="font-mono text-xl font-bold text-violet-400">{stats.songsPlayed}</p>
              <p className="mt-0.5 text-[11px] text-zinc-400">Songs Played</p>
            </div>
            <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/85 p-3 text-center sm:bg-zinc-900/65 sm:backdrop-blur-sm">
              <p className="font-mono text-xl font-bold text-amber-400">
                {stats.availablePlaylists}
              </p>
              <p className="mt-0.5 text-[11px] text-zinc-400">Starter Packs</p>
            </div>
            <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/85 p-3 text-center sm:bg-zinc-900/65 sm:backdrop-blur-sm">
              <p className="font-mono text-xl font-bold text-fuchsia-400">
                {stats.onlineListeners}
              </p>
              <p className="mt-0.5 text-[11px] text-zinc-400">Listening Now</p>
            </div>
          </div>
        </div>
      </section>

      {/* Main Content Sections */}
      <div className="mx-auto flex max-w-5xl flex-col gap-8 px-4 py-8 sm:gap-10 sm:py-10">
        {/* Live Active Rooms (Always Visible) */}
        <section
          id="active-rooms"
          className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-5"
        >
          <div className="mb-3.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400">
                <Activity className="h-4 w-4" />
              </span>
              <div>
                <h2 className="text-sm font-bold text-white sm:text-base">
                  Active Rooms ({activeRoomsList.length})
                </h2>
                <p className="text-[11px] text-zinc-400">
                  Jump straight into any live music session
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void loadActiveRooms()}
              disabled={loadingActiveRooms}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs font-medium text-zinc-300 transition hover:bg-zinc-800 hover:text-white disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingActiveRooms ? "animate-spin" : ""}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
          </div>

          {loadingActiveRooms && activeRoomsList.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-8 text-xs text-zinc-400">
              <Loader2 className="h-4 w-4 animate-spin text-violet-400" />
              <span>Loading active rooms...</span>
            </div>
          ) : activeRoomsList.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-zinc-800 bg-zinc-950/50 px-4 py-8 text-center">
              <p className="text-sm text-zinc-400">
                No active rooms right now — start one and invite your friends!
              </p>
              <button
                type="button"
                onClick={() => {
                  setCreateError(null);
                  setShowCreateModal(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-violet-500"
              >
                <Plus className="h-3.5 w-3.5" /> Create the First Room
              </button>
            </div>
          ) : (
            <ul className="grid gap-2.5 sm:grid-cols-2">
              {activeRoomsList.map((r) => (
                <li
                  key={r.code}
                  className="flex items-center justify-between gap-3 rounded-xl border border-zinc-800/90 bg-zinc-950/70 p-3 transition hover:border-emerald-500/40"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="truncate text-sm font-semibold text-zinc-100">{r.name}</p>
                      <span className="font-mono text-[11px] text-violet-400">{r.code}</span>
                      {r.hasPasscode && (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                          <KeyRound className="h-2.5 w-2.5" /> Private
                        </span>
                      )}
                      {r.keepActive && (
                        <span className="rounded-full bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300">
                          Always On
                        </span>
                      )}
                    </div>
                    <p className="mt-1 flex items-center gap-1.5 text-xs text-zinc-400">
                      <span className="inline-flex items-center gap-1 text-emerald-400">
                        <Users className="h-3 w-3" /> {r.onlineCount}
                      </span>
                      <span>· {r.queueLength} queued</span>
                    </p>
                    {r.nowPlayingTitle && (
                      <p className="mt-0.5 truncate text-[11px] text-zinc-500">
                        ♪ {r.nowPlayingTitle}
                      </p>
                    )}
                  </div>
                  <Link
                    href={`/room/${r.code}`}
                    className="shrink-0 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-emerald-500"
                  >
                    Join
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Dedicated Personal Playlists Section */}
        <section
          id="personal-playlists"
          className="rounded-2xl border border-emerald-500/30 bg-gradient-to-br from-emerald-500/10 via-zinc-900/80 to-zinc-900/70 p-4 sm:p-5"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/30">
                <Repeat className="h-4 w-4" />
              </span>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-bold text-white sm:text-base">
                    Personal Playlists
                  </h2>
                  <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-300 ring-1 ring-emerald-500/30">
                    No Login Needed
                  </span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-zinc-300">
                  Create your own unlisted playlist with a memorable custom code (e.g.{" "}
                  <span className="font-mono text-emerald-300">ROBO-CHILL</span>). It stays hidden
                  from public rooms, loops your songs endlessly, and reopens on any device—or share
                  the link with friends anytime.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => openCreateModal("personal")}
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white shadow-md shadow-emerald-600/20 transition hover:bg-emerald-500"
            >
              <Plus className="h-3.5 w-3.5" /> Create Personal Playlist
            </button>
          </div>

          {personalRooms.length > 0 && (
            <div className="mt-4 border-t border-emerald-500/20 pt-3.5">
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-emerald-300/90">
                Your Saved Personal Playlists ({personalRooms.length})
              </p>
              <ul className="grid gap-2.5 sm:grid-cols-2">
                {personalRooms.map((entry) => {
                  const meta = roomMeta[entry.code];
                  const isActive = meta ? meta.status === "ACTIVE" : true;
                  return (
                    <li
                      key={entry.code}
                      className="flex items-center justify-between gap-2.5 rounded-xl border border-emerald-500/25 bg-zinc-950/75 p-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="truncate text-sm font-semibold text-zinc-100">
                            {entry.name}
                          </p>
                          <span className="font-mono text-[11px] text-emerald-400">
                            {entry.code}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-zinc-400">
                          Personal · Endless Loop
                          {meta ? ` · ${meta.playedCount + meta.queueLength} tracks` : ""}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {isActive && (
                          <Link
                            href={`/room/${entry.code}`}
                            className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-500"
                          >
                            Open
                          </Link>
                        )}
                        <button
                          type="button"
                          onClick={() => handleRemoveRecent(entry.code)}
                          className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
                          title="Remove from saved list"
                          aria-label={`Remove ${entry.name}`}
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </section>

        {/* iOS & Mobile Background Playback Tip */}
        <section className="flex flex-col gap-3 rounded-2xl border border-amber-500/30 bg-gradient-to-r from-amber-500/10 via-zinc-900/80 to-violet-500/10 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/30">
              <Smartphone className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-sm font-semibold text-amber-200">
                Listening with Screen Off on iPhone (iOS) &amp; Mobile?
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-zinc-300">
                Standard Safari &amp; Chrome pause YouTube when locked. To play music in the
                background with your screen off on <strong>iOS or Android</strong> (and save
                battery), open <strong>SongSangai</strong> in{" "}
                <strong className="text-amber-300">Brave Browser</strong> and enable{" "}
                <span className="rounded bg-zinc-900 px-1.5 py-0.5 font-mono text-[11px] text-zinc-200">
                  Settings → Background Play
                </span>
                .
              </p>
            </div>
          </div>
          <a
            href="https://brave.com/download/"
            target="_blank"
            rel="noreferrer"
            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-amber-500/20 px-3.5 py-2 text-xs font-semibold text-amber-200 ring-1 ring-amber-500/40 transition hover:bg-amber-500 hover:text-zinc-950"
          >
            <span>Get Brave</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </section>

        {/* Rooms owned by the signed-in account, on any device */}
        {ownedRooms.length > 0 && (
          <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-5">
            <h2 className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
              <UserRound className="h-4 w-4 text-violet-400" /> Your Rooms ({ownedRooms.length})
            </h2>
            <ul className="grid max-h-96 gap-2.5 overflow-y-auto sm:grid-cols-2">
              {ownedRooms.map((room) => (
                <li
                  key={room.code}
                  className="flex items-center justify-between gap-2.5 rounded-xl border border-zinc-800/90 bg-zinc-950/60 p-3"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-zinc-100">{room.name}</p>
                    <p className="mt-0.5 truncate text-xs text-zinc-500">
                      <span className="font-mono text-violet-400">{room.code}</span>
                      {room.isPersonal ? " · Unlisted" : ""}
                      {room.status === "ENDED" ? " · Ended" : ""}
                    </p>
                  </div>
                  <Link
                    href={
                      room.status === "ENDED"
                        ? `/room/${room.code}/wrapped`
                        : `/room/${room.code}`
                    }
                    className="shrink-0 rounded-lg bg-violet-600/20 px-3 py-1.5 text-xs font-semibold text-violet-300 ring-1 ring-violet-500/40 transition hover:bg-violet-600 hover:text-white"
                  >
                    {room.status === "ENDED" ? "History" : "Open"}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Recent Parties (Only shown if user has visited public party rooms) */}
        {nonPersonalRecentRooms.length > 0 && (
          <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
                <History className="h-4 w-4 text-violet-400" />
                <span>Your Recent Parties ({nonPersonalRecentRooms.length})</span>
              </div>
              {nonPersonalRecentRooms.length > 3 && (
                <button
                  type="button"
                  onClick={() => setShowAllRecentRooms((v) => !v)}
                  className="text-xs font-medium text-violet-400 hover:text-violet-300"
                >
                  {showAllRecentRooms ? "Show less" : `View all (${nonPersonalRecentRooms.length})`}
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
                    className="flex flex-col gap-2.5 rounded-xl border border-zinc-800/90 bg-zinc-950/60 p-3 sm:flex-row sm:items-center sm:justify-between sm:px-4"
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

        {/* Community Tracks (Recent & Favourites) */}
        {(recentSongs.length > 0 || favoriteSongs.length > 0) && (
          <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-5">
            <div className="mb-3.5 flex flex-col gap-2.5 sm:mb-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2">
                <Disc3 className="h-4 w-4 text-violet-400" />
                <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                  Community Tracks
                </h2>
              </div>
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
                      loading="lazy"
                      decoding="async"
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
                      loading="lazy"
                      decoding="async"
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

        {/* Available Features Section */}
        <section>
          <div className="mb-4 text-center sm:mb-5">
            <p className="text-xs font-semibold uppercase tracking-widest text-violet-400">
              What&apos;s Inside
            </p>
            <h2 className="mt-1 text-xl font-bold text-white sm:text-2xl">Available Features</h2>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((feat) => {
              const Icon = feat.icon;
              return (
                <div
                  key={feat.title}
                  className="rounded-2xl border border-zinc-800/90 bg-zinc-900/50 p-4 transition hover:border-zinc-700"
                >
                  <span
                    className={`mb-3 inline-flex h-9 w-9 items-center justify-center rounded-xl ring-1 ${feat.accent}`}
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                  <h3 className="text-sm font-semibold text-zinc-100">{feat.title}</h3>
                  <p className="mt-1 text-xs leading-relaxed text-zinc-400">{feat.description}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* Short How-To Guide */}
        <section>
          <div className="mb-4 text-center sm:mb-5">
            <p className="text-xs font-semibold uppercase tracking-widest text-emerald-400">
              Quick Guide
            </p>
            <h2 className="mt-1 text-xl font-bold text-white sm:text-2xl">
              How SongSangai Works
            </h2>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {HOW_IT_WORKS_STEPS.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.step}
                  className="flex flex-col rounded-2xl border border-zinc-800/90 bg-zinc-900/40 p-4"
                >
                  <div className="mb-2.5 flex items-center justify-between">
                    <span
                      className={`flex h-8 w-8 items-center justify-center rounded-xl ring-1 ${item.accent}`}
                    >
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="font-mono text-xs font-semibold text-zinc-600">
                      0{item.step}
                    </span>
                  </div>
                  <h3 className="text-sm font-semibold text-zinc-100">{item.title}</h3>
                  <p className="mt-1 text-xs leading-relaxed text-zinc-400">{item.description}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* Footer */}
        <footer className="border-t border-zinc-800/80 pt-6 text-center text-xs text-zinc-500">
          <p>
            <strong className="text-zinc-300">SongSangai</strong> (सङ्गै — Listen Together) ·
            Collaborative YouTube Jukebox · No sign-in needed.
          </p>
        </footer>
      </div>

      {/* Create Room Modal (scrollable flex-col so full modal & submit buttons always fit on phones) */}
      {showCreateModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm sm:p-4"
          onClick={() => setShowCreateModal(false)}
        >
          <form
            onSubmit={handleCreateRoom}
            className="flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Sticky Header */}
            <div className="flex shrink-0 items-center justify-between border-b border-zinc-800 px-4 py-3 sm:px-5 sm:py-3.5">
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-violet-600/20 text-violet-400 ring-1 ring-violet-500/40">
                  <Radio className="h-4 w-4" />
                </span>
                <div>
                  <h2 className="text-sm font-bold text-white sm:text-base">
                    {roomType === "personal" ? "Create Personal Playlist" : "Create a Music Room"}
                  </h2>
                  <p className="text-[11px] text-zinc-400">Start playing in seconds</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white"
                aria-label="Close create room modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3.5 sm:px-5 sm:py-4">
              {createError && (
                <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300">
                  {createError}
                </div>
              )}

              {/* Party Room vs Personal Playlist Selector */}
              <div className="grid grid-cols-2 rounded-xl bg-zinc-950 p-1 ring-1 ring-zinc-800">
                <button
                  type="button"
                  onClick={() => setRoomType("party")}
                  className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${
                    roomType === "party"
                      ? "bg-violet-600 text-white"
                      : "text-zinc-400 hover:text-white"
                  }`}
                >
                  <Radio className="h-3.5 w-3.5" /> Party Room
                </button>
                <button
                  type="button"
                  onClick={() => setRoomType("personal")}
                  className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${
                    roomType === "personal"
                      ? "bg-emerald-600 text-white"
                      : "text-zinc-400 hover:text-white"
                  }`}
                >
                  <Repeat className="h-3.5 w-3.5" /> Personal Playlist
                </button>
              </div>
              <p className="text-[11px] leading-relaxed text-zinc-400">
                {roomType === "personal"
                  ? "Unlisted from public Active Rooms, loops your tracks automatically, and stays saved forever via your custom code."
                  : "Public collaborative room where friends join, add songs, and vote live."}
              </p>

              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-400">
                  {roomType === "personal" ? "Playlist Name" : "Room Name"}
                </label>
                <input
                  type="text"
                  placeholder={
                    roomType === "personal"
                      ? "e.g. Late Night Chill, Gym Hits"
                      : "e.g. Friday Night Mix, Road Trip"
                  }
                  value={roomName}
                  onChange={(e) => setRoomName(e.target.value)}
                  className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3.5 py-2 text-sm text-white outline-none focus:border-violet-500"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-400">
                  Custom Room Code (Optional)
                </label>
                <input
                  type="text"
                  maxLength={20}
                  placeholder="e.g. ROBO-CHILL (blank for random)"
                  value={customCode}
                  onChange={(e) =>
                    setCustomCode(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ""))
                  }
                  className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3.5 py-2 font-mono text-sm uppercase text-white outline-none focus:border-violet-500"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-400">
                    Your Nickname
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Alex"
                    value={hostNickname}
                    onChange={(e) => setHostNickname(e.target.value)}
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3.5 py-2 text-sm text-white outline-none focus:border-violet-500"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-400">
                    4-Digit PIN (Optional)
                  </label>
                  <div className="relative">
                    <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      placeholder="Optional PIN"
                      value={passcode}
                      onChange={(e) => setPasscode(e.target.value.replace(/\s+/g, ""))}
                      className="w-full rounded-xl border border-zinc-700 bg-zinc-950 py-2 pl-9 pr-3 text-sm text-white outline-none focus:border-violet-500"
                    />
                  </div>
                </div>
              </div>

              <div>
                <p className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-zinc-400">
                  <ListMusic className="h-3.5 w-3.5 text-violet-400" />
                  <span>Starter Mood Playlist (Optional)</span>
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
            </div>

            {/* Sticky Footer */}
            <div className="flex shrink-0 items-center gap-2 border-t border-zinc-800 px-4 py-3 sm:px-5">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="flex-1 rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-2 text-sm font-medium text-zinc-300 transition hover:bg-zinc-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creating}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold text-white transition disabled:opacity-50 ${
                  roomType === "personal"
                    ? "bg-emerald-600 hover:bg-emerald-500"
                    : "bg-violet-600 hover:bg-violet-500"
                }`}
              >
                {creating ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Creating...
                  </>
                ) : (
                  <>
                    <Radio className="h-4 w-4" />{" "}
                    {roomType === "personal" ? "Create Playlist" : "Create Room"}
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      )}
      {showAccount && <AccountModal onClose={closeAccount} />}
    </main>
  );
}
