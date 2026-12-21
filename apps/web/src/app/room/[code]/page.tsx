"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { io, type Socket } from "socket.io-client";
import {
  ArrowDown,
  ArrowUp,
  Check,
  Coins,
  Copy,
  Crown,
  Headphones,
  Lock,
  Pause,
  Play,
  Power,
  QrCode,
  Radio,
  Scissors,
  Settings,
  SkipForward,
  Trash2,
  Tv,
  Unlock,
  Users,
  WifiOff,
  Zap,
} from "lucide-react";
import {
  formatDuration,
  type ClientToServerEvents,
  type PlaybackMode,
  type RoomSettings,
  type RoomSnapshot,
  type ServerToClientEvents,
  type SkipSegment,
  type VotingMode,
  type WrappedSummary,
} from "@vibequeue/shared";
import { YouTubePlayer } from "@/components/YouTubePlayer";
import { AddSongPanel } from "@/components/AddSongPanel";
import { QrInviteModal } from "@/components/QrInviteModal";
import {
  FloatingReactionsOverlay,
  ReactionBar,
  type FloatingReactionItem,
} from "@/components/FloatingReactions";
import { SkipTugOfWar } from "@/components/SkipTugOfWar";
import { PartyWrappedModal } from "@/components/PartyWrappedModal";

const SERVER_URL = process.env.NEXT_PUBLIC_SERVER_URL ?? "http://localhost:4000";

export default function RoomPage() {
  const params = useParams<{ code: string }>();
  const roomCode = (params.code ?? "").toUpperCase();

  const socketRef = useRef<Socket<ServerToClientEvents, ClientToServerEvents> | null>(null);
  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null);
  const [serverTimeOffsetMs, setServerTimeOffsetMs] = useState(0);
  const [hostConnected, setHostConnected] = useState(true);
  const [needsNickname, setNeedsNickname] = useState(false);
  const [nicknameInput, setNicknameInput] = useState("");
  const [statusError, setStatusError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [showQrModal, setShowQrModal] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [mySkipChoice, setMySkipChoice] = useState<"skip" | "keep" | null>(null);
  const [reactions, setReactions] = useState<FloatingReactionItem[]>([]);
  const [wrapped, setWrapped] = useState<WrappedSummary | null>(null);

  const showTransientNotice = useCallback((message: string) => {
    setNotice(message);
    setTimeout(() => {
      setNotice((prev) => (prev === message ? null : prev));
    }, 5000);
  }, []);

  const connectAndJoin = useCallback(
    (nickname: string, existingToken?: string) => {
      if (!roomCode) return;

      socketRef.current?.disconnect();

      const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io(SERVER_URL, {
        transports: ["websocket", "polling"],
      });
      socketRef.current = socket;

      socket.on("connect", () => {
        socket.emit("room:join", { roomCode, nickname, guestToken: existingToken }, (res) => {
          if (!res.ok || !res.data) {
            setStatusError(res.error ?? "Failed to join room");
            return;
          }
          localStorage.setItem(`vq_token_${roomCode}`, res.data.guestToken);
          localStorage.setItem(`vq_nick_${roomCode}`, res.data.snapshot.self.nickname);
          setServerTimeOffsetMs(res.data.snapshot.serverNowMs - Date.now());
          const host = res.data.snapshot.participants.find(
            (p) => p.id === res.data!.snapshot.room.hostParticipantId
          );
          setHostConnected(host ? host.isConnected : true);
          setSnapshot(res.data.snapshot);
          setNeedsNickname(false);
          setStatusError(null);
        });
      });

      socket.on("queue:updated", ({ queue }) => {
        setSnapshot((prev) => (prev ? { ...prev, queue } : prev));
      });

      socket.on("playback:updated", ({ playback, serverNowMs }) => {
        setServerTimeOffsetMs(serverNowMs - Date.now());
        setSnapshot((prev) => {
          if (!prev) return prev;
          if (prev.playback.nowPlaying?.id !== playback.nowPlaying?.id) {
            setMySkipChoice(null);
          }
          return { ...prev, playback, serverNowMs };
        });
      });

      socket.on("room:participants", ({ participants }) => {
        setSnapshot((prev) => {
          if (!prev) return prev;
          const updatedSelf = participants.find((p) => p.id === prev.self.id) ?? prev.self;
          return { ...prev, participants, self: updatedSelf };
        });
      });

      socket.on("room:host_status", ({ hostConnected: connected }) => {
        setHostConnected(connected);
      });

      socket.on("room:settings_updated", ({ playbackMode, votingMode, settings }) => {
        setSnapshot((prev) =>
          prev
            ? {
                ...prev,
                room: { ...prev.room, playbackMode, votingMode, settings },
              }
            : prev
        );
      });

      socket.on("skip:updated", ({ skipState }) => {
        setSnapshot((prev) => (prev ? { ...prev, skipState } : prev));
      });

      socket.on("reaction:received", ({ id, emoji, nickname: sender }) => {
        const item: FloatingReactionItem = {
          id,
          emoji,
          nickname: sender,
          offsetPct: 14 + Math.random() * 72,
        };
        setReactions((prev) => [...prev.slice(-24), item]);
        setTimeout(() => {
          setReactions((prev) => prev.filter((r) => r.id !== id));
        }, 2700);
      });

      socket.on("room:ended", ({ wrapped: summary }) => {
        setWrapped(summary);
      });
    },
    [roomCode]
  );

  useEffect(() => {
    if (!roomCode) return;
    const savedToken = localStorage.getItem(`vq_token_${roomCode}`) ?? undefined;
    const savedNick = localStorage.getItem(`vq_nick_${roomCode}`);

    if (!savedToken && !savedNick) {
      setNeedsNickname(true);
      return;
    }

    connectAndJoin(savedNick ?? "Guest", savedToken);

    return () => {
      socketRef.current?.disconnect();
    };
  }, [roomCode, connectAndJoin]);

  // Live playback progress timer for the Now Playing bar
  useEffect(() => {
    const playback = snapshot?.playback;
    if (!playback?.nowPlaying) {
      setElapsedSec(0);
      return;
    }

    const computeElapsed = () => {
      const base = playback.offsetSec;
      const approxServerNow = Date.now() + serverTimeOffsetMs;
      const raw = playback.isPlaying
        ? base + Math.max(0, (approxServerNow - playback.startedAtServerMs) / 1000)
        : base;
      const dur = playback.nowPlaying?.durationSec ?? 0;
      return dur > 0 ? Math.min(raw, dur) : raw;
    };

    setElapsedSec(computeElapsed());
    if (!playback.isPlaying) return;

    const interval = setInterval(() => {
      setElapsedSec(computeElapsed());
    }, 1000);

    return () => clearInterval(interval);
  }, [snapshot?.playback, serverTimeOffsetMs]);

  function handleJoinWithNickname(e: React.FormEvent) {
    e.preventDefault();
    const nick = nicknameInput.trim() || "Guest";
    localStorage.setItem(`vq_nick_${roomCode}`, nick);
    connectAndJoin(nick);
  }

  function handleAddSong(payload: {
    urlOrId: string;
    title?: string;
    channelName?: string;
    durationSec?: number;
  }) {
    if (!socketRef.current) return;
    setAdding(true);
    setStatusError(null);
    socketRef.current.emit("queue:add", { roomCode, ...payload }, (res) => {
      setAdding(false);
      if (!res.ok) {
        setStatusError(res.error ?? "Could not add song");
      }
    });
  }

  function handleImportPlaylist(playlistUrlOrId: string) {
    if (!socketRef.current) return;
    setAdding(true);
    setStatusError(null);
    socketRef.current.emit("queue:import_playlist", { roomCode, playlistUrlOrId }, (res) => {
      setAdding(false);
      if (!res.ok) {
        setStatusError(res.error ?? "Could not import playlist");
      } else if (res.data) {
        const skippedNote =
          res.data.skippedCount > 0 ? ` (${res.data.skippedCount} skipped)` : "";
        showTransientNotice(`Imported ${res.data.addedCount} songs from playlist${skippedNote}.`);
      }
    });
  }

  function handleVote(queueItemId: string, delta: number) {
    setStatusError(null);
    socketRef.current?.emit("queue:vote", { roomCode, queueItemId, delta }, (res) => {
      if (!res.ok && res.error) setStatusError(res.error);
    });
  }

  function handleSkipVote(choice: "skip" | "keep") {
    setStatusError(null);
    socketRef.current?.emit("playback:skip_vote", { roomCode, choice }, (res) => {
      if (!res.ok && res.error) {
        setStatusError(res.error);
      } else {
        setMySkipChoice(choice);
      }
    });
  }

  function handleSendReaction(emoji: string) {
    socketRef.current?.emit("reaction:send", { roomCode, emoji });
  }

  function handlePlaybackControl(
    action: "play" | "pause" | "skip" | "seek" | "ended",
    offsetSec?: number
  ) {
    socketRef.current?.emit("playback:control", { roomCode, action, offsetSec }, (res) => {
      if (!res.ok && res.error) setStatusError(res.error);
    });
  }

  function handlePlayerError() {
    showTransientNotice("Video unavailable or restricted — skipping to next track.");
    handlePlaybackControl("skip");
  }

  function handleSponsorSkip(segment: SkipSegment) {
    const label = segment.category.replace("_", " ");
    showTransientNotice(`SponsorBlock: auto-skipped non-music section (${label}).`);
  }

  function handleRemove(queueItemId: string) {
    socketRef.current?.emit("queue:remove", { roomCode, queueItemId }, (res) => {
      if (!res.ok && res.error) setStatusError(res.error);
    });
  }

  function handleUpdateSettings(updates: {
    playbackMode?: PlaybackMode;
    votingMode?: VotingMode;
    settings?: Partial<RoomSettings>;
  }) {
    socketRef.current?.emit("room:update_settings", { roomCode, ...updates }, (res) => {
      if (!res.ok && res.error) setStatusError(res.error);
    });
  }

  function handleEndParty() {
    if (!window.confirm("End this party session and generate Party Wrapped for everyone?")) {
      return;
    }
    socketRef.current?.emit("room:end", { roomCode }, (res) => {
      if (!res.ok && res.error) {
        setStatusError(res.error);
      } else if (res.data?.wrapped) {
        setWrapped(res.data.wrapped);
      }
    });
  }

  async function handleCopyInvite() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      setStatusError("Could not copy invite link");
    }
  }

  if (needsNickname) {
    return (
      <main className="flex min-h-screen items-center justify-center px-4 py-12">
        <form
          onSubmit={handleJoinWithNickname}
          className="flex w-full max-w-sm flex-col gap-4 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-6"
        >
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-violet-400">
              Joining Room {roomCode}
            </p>
            <h1 className="mt-1 text-xl font-bold">Pick a nickname</h1>
          </div>
          <input
            type="text"
            placeholder="Your nickname"
            value={nicknameInput}
            onChange={(e) => setNicknameInput(e.target.value)}
            autoFocus
            className="rounded-xl border border-zinc-700 bg-zinc-950 px-3.5 py-2.5 text-sm outline-none focus:border-emerald-500"
          />
          <button
            type="submit"
            className="rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-500"
          >
            Enter Room
          </button>
        </form>
      </main>
    );
  }

  if (!snapshot) {
    return (
      <main className="flex min-h-screen items-center justify-center p-6">
        <div className="text-center">
          <p className="text-lg font-medium text-zinc-200">
            {statusError ? statusError : `Connecting to ${roomCode}...`}
          </p>
        </div>
      </main>
    );
  }

  const isAdmin = snapshot.self.role === "ADMIN";
  const onlineCount = snapshot.participants.filter((p) => p.isConnected).length;
  const nowPlaying = snapshot.playback.nowPlaying;
  const isPlaying = snapshot.playback.isPlaying;
  const { settings, playbackMode, votingMode } = snapshot.room;
  const durationSec = nowPlaying?.durationSec ?? 0;
  const progressPct = durationSec > 0 ? Math.min(100, (elapsedSec / durationSec) * 100) : 0;

  const leaderboard = [...snapshot.participants]
    .filter((p) => p.karmaScore > 0)
    .sort((a, b) => b.karmaScore - a.karmaScore)
    .slice(0, 3);

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-zinc-800 pb-4">
        <div>
          <h1 className="text-2xl font-bold">{snapshot.room.name}</h1>
          <p className="text-sm text-zinc-400">
            Room Code: <span className="font-mono font-semibold text-violet-400">{roomCode}</span> ·{" "}
            {isAdmin ? "Host" : "Guest"} ({snapshot.self.nickname}) ·{" "}
            <span className="text-zinc-300">
              {playbackMode === "SYNCED" ? "Synced Mode" : "Host Speaker"}
            </span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {votingMode === "TOKENS" && (
            <div
              className="flex items-center gap-1.5 rounded-full bg-amber-500/15 px-3.5 py-1.5 text-xs font-semibold text-amber-300 ring-1 ring-amber-500/30"
              title="Vibe Tokens regenerate +1 every 3 minutes (max 10)"
            >
              <Zap className="h-3.5 w-3.5" /> {snapshot.self.tokensRemaining} tokens
            </div>
          )}
          <button
            onClick={() => setShowQrModal(true)}
            className="flex items-center gap-1.5 rounded-full bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-zinc-300 ring-1 ring-zinc-800 transition hover:bg-zinc-800"
          >
            <QrCode className="h-3.5 w-3.5 text-violet-400" /> QR
          </button>
          <button
            onClick={handleCopyInvite}
            className="flex items-center gap-1.5 rounded-full bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-zinc-300 ring-1 ring-zinc-800 transition hover:bg-zinc-800"
          >
            {copiedLink ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-400" /> Copied
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5 text-violet-400" /> Link
              </>
            )}
          </button>
          <Link
            href={`/room/${roomCode}/tv`}
            target="_blank"
            className="flex items-center gap-1.5 rounded-full bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-zinc-300 ring-1 ring-zinc-800 transition hover:bg-zinc-800"
            title="Open full-screen TV / Party Display"
          >
            <Tv className="h-3.5 w-3.5 text-fuchsia-400" /> TV
          </Link>
          {isAdmin && (
            <>
              <button
                onClick={() =>
                  handleUpdateSettings({ settings: { queueLocked: !settings.queueLocked } })
                }
                className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium ring-1 transition ${
                  settings.queueLocked
                    ? "bg-amber-500/20 text-amber-300 ring-amber-500/40"
                    : "bg-zinc-900 text-zinc-300 ring-zinc-800 hover:bg-zinc-800"
                }`}
                title={settings.queueLocked ? "Unlock queue" : "Lock queue"}
              >
                {settings.queueLocked ? (
                  <>
                    <Lock className="h-3.5 w-3.5" /> Locked
                  </>
                ) : (
                  <>
                    <Unlock className="h-3.5 w-3.5" /> Open
                  </>
                )}
              </button>
              <button
                onClick={() => setShowSettings((s) => !s)}
                className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium ring-1 transition ${
                  showSettings
                    ? "bg-violet-600/20 text-violet-300 ring-violet-500/40"
                    : "bg-zinc-900 text-zinc-300 ring-zinc-800 hover:bg-zinc-800"
                }`}
              >
                <Settings className="h-3.5 w-3.5" /> Rules
              </button>
              <button
                onClick={handleEndParty}
                className="flex items-center gap-1.5 rounded-full bg-rose-500/15 px-3.5 py-1.5 text-xs font-medium text-rose-300 ring-1 ring-rose-500/30 transition hover:bg-rose-500/25"
                title="End party and show Party Wrapped"
              >
                <Power className="h-3.5 w-3.5" /> End
              </button>
            </>
          )}
          <div className="flex items-center gap-2 rounded-full bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-zinc-300 ring-1 ring-zinc-800">
            <Users className="h-3.5 w-3.5 text-emerald-400" />
            <span>{onlineCount}</span>
          </div>
        </div>
      </header>

      {/* Host Room Settings Drawer */}
      {isAdmin && showSettings && (
        <section className="mb-6 space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900/80 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Playback Mode
              </p>
              <p className="text-xs text-zinc-500">
                Play audio only on your device or synced on everyone&apos;s device.
              </p>
            </div>
            <div className="flex rounded-xl bg-zinc-950 p-1 ring-1 ring-zinc-800">
              <button
                type="button"
                onClick={() => handleUpdateSettings({ playbackMode: "HOST_ONLY" })}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  playbackMode === "HOST_ONLY"
                    ? "bg-violet-600 text-white"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                <Radio className="h-3.5 w-3.5" /> Host Speaker
              </button>
              <button
                type="button"
                onClick={() => handleUpdateSettings({ playbackMode: "SYNCED" })}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  playbackMode === "SYNCED"
                    ? "bg-violet-600 text-white"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                <Headphones className="h-3.5 w-3.5" /> Synced Mode
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-800/80 pt-3">
            <div>
              <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-400">
                <Coins className="h-3.5 w-3.5 text-amber-400" /> Voting Economy
              </p>
              <p className="text-xs text-zinc-500">
                Classic (1 upvote/downvote) or Vibe Tokens (Super-Boost tracks, +1 token every 3m).
              </p>
            </div>
            <div className="flex rounded-xl bg-zinc-950 p-1 ring-1 ring-zinc-800">
              <button
                type="button"
                onClick={() => handleUpdateSettings({ votingMode: "CLASSIC" })}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  votingMode === "CLASSIC"
                    ? "bg-violet-600 text-white"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                Classic
              </button>
              <button
                type="button"
                onClick={() => handleUpdateSettings({ votingMode: "TOKENS" })}
                className={`flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  votingMode === "TOKENS"
                    ? "bg-amber-500 text-zinc-950"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                <Zap className="h-3.5 w-3.5" /> Vibe Tokens
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between border-t border-zinc-800/80 pt-3">
            <div>
              <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-400">
                <Scissors className="h-3.5 w-3.5 text-emerald-400" /> SponsorBlock Auto-Trim
              </p>
              <p className="text-xs text-zinc-500">
                Automatically skip non-music intros, talking, and outros.
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                handleUpdateSettings({
                  settings: { sponsorBlockEnabled: !settings.sponsorBlockEnabled },
                })
              }
              className={`rounded-full px-3.5 py-1 text-xs font-semibold transition ${
                settings.sponsorBlockEnabled
                  ? "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40"
                  : "bg-zinc-800 text-zinc-400"
              }`}
            >
              {settings.sponsorBlockEnabled ? "Enabled" : "Disabled"}
            </button>
          </div>

          <div className="grid gap-4 border-t border-zinc-800/80 pt-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-xs text-zinc-400">
              <span>Max queued songs per guest ({settings.maxSongsPerUser})</span>
              <input
                type="range"
                min={1}
                max={15}
                value={settings.maxSongsPerUser}
                onChange={(e) =>
                  handleUpdateSettings({ settings: { maxSongsPerUser: Number(e.target.value) } })
                }
                className="accent-violet-500"
              />
            </label>
            <label className="flex flex-col gap-1.5 text-xs text-zinc-400">
              <span>Max song duration ({Math.round(settings.maxSongDurationSec / 60)} min)</span>
              <input
                type="range"
                min={180}
                max={1200}
                step={60}
                value={settings.maxSongDurationSec}
                onChange={(e) =>
                  handleUpdateSettings({
                    settings: { maxSongDurationSec: Number(e.target.value) },
                  })
                }
                className="accent-violet-500"
              />
            </label>
          </div>
        </section>
      )}

      {!hostConnected && !isAdmin && (
        <div className="mb-4 flex items-center gap-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-sm text-amber-200">
          <WifiOff className="h-4 w-4 shrink-0" />
          <span>
            Host disconnected — room stays open for a 5-minute grace period while they reconnect.
          </span>
        </div>
      )}

      {statusError && (
        <div className="mb-4 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-sm text-red-300">
          {statusError}
        </div>
      )}

      {notice && (
        <div className="mb-4 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-200">
          {notice}
        </div>
      )}

      {/* Now Playing */}
      <section className="mb-6 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-violet-400">
              Now Playing (#1)
            </span>
            {nowPlaying && (
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                  isPlaying
                    ? "bg-emerald-500/15 text-emerald-300"
                    : "bg-zinc-800 text-zinc-400"
                }`}
              >
                {isPlaying ? "Playing" : "Paused"}
              </span>
            )}
            {nowPlaying && settings.sponsorBlockEnabled && nowPlaying.skipSegments.length > 0 && (
              <span
                className="flex items-center gap-1 rounded-full bg-violet-500/15 px-2 py-0.5 text-[11px] font-medium text-violet-300"
                title="Non-music intros/outros will be auto-skipped"
              >
                <Scissors className="h-3 w-3" /> SponsorBlock ({nowPlaying.skipSegments.length})
              </span>
            )}
          </div>
          {isAdmin && nowPlaying && (
            <div className="flex items-center gap-2">
              <button
                onClick={() => handlePlaybackControl(isPlaying ? "pause" : "play")}
                className="flex items-center gap-1.5 rounded-lg bg-zinc-800 px-3 py-1.5 text-xs font-medium transition hover:bg-zinc-700"
              >
                {isPlaying ? (
                  <>
                    <Pause className="h-3.5 w-3.5" /> Pause
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5" /> Play
                  </>
                )}
              </button>
              <button
                onClick={() => handlePlaybackControl("skip")}
                className="flex items-center gap-1.5 rounded-lg bg-zinc-800 px-3 py-1.5 text-xs font-medium transition hover:bg-zinc-700"
              >
                <SkipForward className="h-3.5 w-3.5" /> Skip
              </button>
            </div>
          )}
        </div>
        {nowPlaying ? (
          <>
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
              {isAdmin || playbackMode === "SYNCED" ? (
                <YouTubePlayer
                  mode={isAdmin ? "host" : "synced_guest"}
                  videoId={nowPlaying.youtubeVideoId}
                  isPlaying={isPlaying}
                  offsetSec={snapshot.playback.offsetSec}
                  startedAtServerMs={snapshot.playback.startedAtServerMs}
                  serverTimeOffsetMs={serverTimeOffsetMs}
                  skipSegments={nowPlaying.skipSegments}
                  sponsorBlockEnabled={settings.sponsorBlockEnabled}
                  onEnded={isAdmin ? () => handlePlaybackControl("ended") : undefined}
                  onError={isAdmin ? handlePlayerError : undefined}
                  onPlayStateChange={
                    isAdmin
                      ? (playing, currentTimeSec) =>
                          handlePlaybackControl(playing ? "play" : "pause", currentTimeSec)
                      : undefined
                  }
                  onSponsorSkip={handleSponsorSkip}
                />
              ) : (
                <img
                  src={nowPlaying.thumbnailUrl}
                  alt={nowPlaying.title}
                  className="aspect-video w-full rounded-xl object-cover sm:w-56"
                />
              )}
              <div className="min-w-0 flex-1">
                <h2 className="text-lg font-semibold">{nowPlaying.title}</h2>
                <p className="text-sm text-zinc-400">{nowPlaying.channelName}</p>
                <p className="mt-1.5 text-xs text-zinc-500">
                  Added by {nowPlaying.addedByNickname}
                </p>

                {durationSec > 0 && (
                  <div className="mt-4">
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                      <div
                        className="h-full rounded-full bg-violet-500 transition-all duration-500"
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                    <div className="mt-1 flex justify-between font-mono text-[11px] text-zinc-500">
                      <span>{formatDuration(elapsedSec)}</span>
                      <span>{formatDuration(durationSec)}</span>
                    </div>
                  </div>
                )}

                <div className="mt-4">
                  <ReactionBar onSend={handleSendReaction} />
                </div>
              </div>
            </div>

            <SkipTugOfWar
              skipState={snapshot.skipState}
              myChoice={mySkipChoice}
              onVote={handleSkipVote}
            />
          </>
        ) : (
          <p className="text-sm text-zinc-400">
            No song playing yet. Search YouTube or paste a link below to start!
          </p>
        )}
      </section>

      {/* DJ Karma Leaderboard Strip */}
      {leaderboard.length > 0 && (
        <section className="mb-6 flex flex-wrap items-center gap-2 rounded-2xl border border-zinc-800/80 bg-zinc-900/50 px-4 py-3">
          <span className="mr-1 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-amber-400">
            <Crown className="h-3.5 w-3.5" /> Top DJs
          </span>
          {leaderboard.map((dj, idx) => (
            <span
              key={dj.id}
              className={`rounded-full px-3 py-1 text-xs font-medium ${
                idx === 0
                  ? "bg-amber-500/20 text-amber-200 ring-1 ring-amber-500/40"
                  : "bg-zinc-800/80 text-zinc-300"
              }`}
            >
              {idx === 0 ? "👑 " : `#${idx + 1} `}
              {dj.nickname} · {dj.karmaScore}
            </span>
          ))}
        </section>
      )}

      {/* Add Song / Search / Playlist Import Panel */}
      <AddSongPanel
        isAdmin={isAdmin}
        disabled={settings.queueLocked && !isAdmin}
        lockedForGuest={settings.queueLocked && !isAdmin}
        adding={adding}
        onAddSong={handleAddSong}
        onImportPlaylist={handleImportPlaylist}
      />

      {/* Up Next Voting Queue */}
      <section>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-zinc-400">
          Up Next ({snapshot.queue.length}) — Highest Vote Plays #2
        </h2>
        {snapshot.queue.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-800 p-8 text-center text-sm text-zinc-500">
            Queue is empty. Add a track and vote it to the top!
          </div>
        ) : (
          <ul className="space-y-2.5">
            {snapshot.queue.map((item, idx) => {
              const myVote = item.votesByParticipant[snapshot.self.id] ?? 0;
              return (
                <li
                  key={item.id}
                  className="flex items-center gap-3 rounded-xl border border-zinc-800 bg-zinc-900/60 p-3"
                >
                  <span className="w-6 text-center font-mono text-xs text-zinc-500">
                    #{idx + 2}
                  </span>
                  <img
                    src={item.thumbnailUrl}
                    alt={item.title}
                    className="h-12 w-20 rounded-lg object-cover"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{item.title}</p>
                    <p className="truncate text-xs text-zinc-400">
                      {item.channelName}
                      {item.durationSec > 0 ? ` · ${formatDuration(item.durationSec)}` : ""} · added
                      by {item.addedByNickname}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {votingMode === "TOKENS" ? (
                      <>
                        <span className="min-w-[2.5ch] text-center font-mono text-sm font-semibold text-amber-300">
                          {item.netVotes}
                        </span>
                        <button
                          onClick={() => handleVote(item.id, 1)}
                          disabled={snapshot.self.tokensRemaining < 1}
                          className="rounded-lg bg-zinc-800 px-2 py-1.5 text-xs font-semibold text-zinc-200 transition hover:bg-violet-600 hover:text-white disabled:opacity-40"
                          title="Spend 1 Vibe Token (+1)"
                        >
                          +1
                        </button>
                        <button
                          onClick={() => handleVote(item.id, 3)}
                          disabled={snapshot.self.tokensRemaining < 3}
                          className="flex items-center gap-0.5 rounded-lg bg-amber-500/20 px-2 py-1.5 text-xs font-semibold text-amber-300 ring-1 ring-amber-500/40 transition hover:bg-amber-500 hover:text-zinc-950 disabled:opacity-40"
                          title="Super-Boost: Spend 3 Vibe Tokens (+3)"
                        >
                          <Zap className="h-3 w-3" /> +3
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          onClick={() => handleVote(item.id, 1)}
                          className={`rounded-lg p-1.5 transition ${
                            myVote === 1
                              ? "bg-emerald-500/20 text-emerald-400"
                              : "bg-zinc-800 text-zinc-400 hover:text-white"
                          }`}
                          title="Upvote"
                        >
                          <ArrowUp className="h-4 w-4" />
                        </button>
                        <span className="min-w-[2ch] text-center font-mono text-sm font-semibold">
                          {item.netVotes}
                        </span>
                        <button
                          onClick={() => handleVote(item.id, -1)}
                          className={`rounded-lg p-1.5 transition ${
                            myVote === -1
                              ? "bg-rose-500/20 text-rose-400"
                              : "bg-zinc-800 text-zinc-400 hover:text-white"
                          }`}
                          title="Downvote"
                        >
                          <ArrowDown className="h-4 w-4" />
                        </button>
                      </>
                    )}
                    {(isAdmin || item.addedByParticipantId === snapshot.self.id) && (
                      <button
                        onClick={() => handleRemove(item.id)}
                        className="ml-1 rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-800 hover:text-rose-400"
                        title="Remove"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <FloatingReactionsOverlay items={reactions} />

      {showQrModal && typeof window !== "undefined" && (
        <QrInviteModal
          roomCode={roomCode}
          roomName={snapshot.room.name}
          inviteUrl={window.location.href}
          onClose={() => setShowQrModal(false)}
        />
      )}

      {wrapped && <PartyWrappedModal wrapped={wrapped} />}
    </main>
  );
}
