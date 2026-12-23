"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { io, type Socket } from "socket.io-client";
import { QRCodeSVG } from "qrcode.react";
import {
  Crown,
  KeyRound,
  Maximize2,
  MessageCircle,
  MessageSquareHeart,
  Mic2,
  Minimize2,
  Music2,
  Users,
  Volume2,
  VolumeX,
} from "lucide-react";
import {
  formatDuration,
  type ClientToServerEvents,
  type RoomSnapshot,
  type ServerToClientEvents,
  type WrappedSummary,
} from "@vibequeue/shared";
import {
  FloatingReactionsOverlay,
  type FloatingReactionItem,
} from "@/components/FloatingReactions";
import { PartyWrappedModal } from "@/components/PartyWrappedModal";
import { LyricsPanel } from "@/components/LyricsPanel";
import { CinemaLyricsOverlay } from "@/components/CinemaLyricsOverlay";
import { YouTubePlayer } from "@/components/YouTubePlayer";

const SERVER_URL = process.env.NEXT_PUBLIC_SERVER_URL ?? "http://localhost:4000";

export default function TvDisplayPage() {
  const params = useParams<{ code: string }>();
  const roomCode = (params.code ?? "").toUpperCase();

  const socketRef = useRef<Socket<ServerToClientEvents, ClientToServerEvents> | null>(null);
  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null);
  const [serverTimeOffsetMs, setServerTimeOffsetMs] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [reactions, setReactions] = useState<FloatingReactionItem[]>([]);
  const [wrapped, setWrapped] = useState<WrappedSummary | null>(null);
  const [mysteryBanner, setMysteryBanner] = useState<string | null>(null);
  const [showLyrics, setShowLyrics] = useState(true);
  const [tvSoundEnabled, setTvSoundEnabled] = useState(false);
  const [focusedPane, setFocusedPane] = useState<"none" | "video" | "lyrics">("none");
  const [cinemaMode, setCinemaMode] = useState(false);
  const [cinemaSubtitles, setCinemaSubtitles] = useState(true);
  const [needsPasscode, setNeedsPasscode] = useState(false);
  const [passcodeInput, setPasscodeInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [joinUrl, setJoinUrl] = useState("");

  useEffect(() => {
    if (typeof window !== "undefined") {
      setJoinUrl(`${window.location.origin}/room/${roomCode}`);
    }
  }, [roomCode]);

  const connectTv = useCallback(
    (passcode?: string) => {
      if (!roomCode) return;

      socketRef.current?.disconnect();
      const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io(SERVER_URL, {
        transports: ["websocket", "polling"],
      });
      socketRef.current = socket;

      const tvToken = localStorage.getItem(`vq_tv_token_${roomCode}`) ?? undefined;

      socket.on("connect", () => {
        socket.emit(
          "room:join",
          { roomCode, nickname: "TV Display", guestToken: tvToken, passcode },
          (res) => {
            if (!res.ok || !res.data) {
              if (res.error === "PASSCODE_REQUIRED" || res.error === "Invalid room passcode") {
                setNeedsPasscode(true);
                setError(res.error === "Invalid room passcode" ? res.error : null);
                return;
              }
              setError(res.error ?? "Room not found");
              return;
            }
            localStorage.setItem(`vq_tv_token_${roomCode}`, res.data.guestToken);
            setServerTimeOffsetMs(res.data.snapshot.serverNowMs - Date.now());
            setSnapshot(res.data.snapshot);
            setNeedsPasscode(false);
            setError(null);
          }
        );
      });

      socket.on("queue:updated", ({ queue }) => {
        setSnapshot((prev) => (prev ? { ...prev, queue } : prev));
      });

      socket.on("playback:updated", ({ playback, serverNowMs }) => {
        setServerTimeOffsetMs(serverNowMs - Date.now());
        setSnapshot((prev) => {
          if (!prev) return prev;
          if (prev.playback.nowPlaying?.id !== playback.nowPlaying?.id) {
            setElapsedSec(playback.offsetSec ?? 0);
          }
          return { ...prev, playback, serverNowMs };
        });
      });

      socket.on("room:participants", ({ participants }) => {
        setSnapshot((prev) => (prev ? { ...prev, participants } : prev));
      });

      socket.on("chat:message", ({ message }) => {
        setSnapshot((prev) =>
          prev
            ? { ...prev, chatMessages: [...(prev.chatMessages ?? []), message].slice(-50) }
            : prev
        );
      });

      socket.on("reaction:received", ({ id, emoji, nickname }) => {
        const item: FloatingReactionItem = {
          id,
          emoji,
          nickname,
          offsetPct: 12 + Math.random() * 76,
        };
        setReactions((prev) => [...prev.slice(-24), item]);
        setTimeout(() => {
          setReactions((prev) => prev.filter((r) => r.id !== id));
        }, 2700);
      });

      socket.on("room:mystery_reveal", ({ trackTitle, addedByNickname, bonusKarma }) => {
        const msg = `🎭 Mystery DJ Reveal: "${trackTitle}" was picked by ${addedByNickname} (+${bonusKarma} Karma!)`;
        setMysteryBanner(msg);
        setTimeout(() => setMysteryBanner((prev) => (prev === msg ? null : prev)), 6000);
      });

      socket.on("room:ended", ({ wrapped: summary }) => {
        setWrapped(summary);
      });
    },
    [roomCode]
  );

  useEffect(() => {
    connectTv();
    return () => {
      socketRef.current?.disconnect();
    };
  }, [connectTv]);

  // Press Escape to exit Video/Lyrics fullscreen or Cinema Mode
  useEffect(() => {
    if (focusedPane === "none" && !cinemaMode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setFocusedPane("none");
        setCinemaMode(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [focusedPane, cinemaMode]);

  // Wall-clock elapsed timer when TV Sound is OFF (when TV Sound is ON, YouTubePlayer.onTimeUpdate is the single clock source)
  useEffect(() => {
    const playback = snapshot?.playback;
    if (!playback?.nowPlaying) {
      setElapsedSec(0);
      return;
    }

    const compute = () => {
      const approxNow = Date.now() + serverTimeOffsetMs;
      const raw = playback.isPlaying
        ? playback.offsetSec + Math.max(0, (approxNow - playback.startedAtServerMs) / 1000)
        : playback.offsetSec;
      const dur = playback.nowPlaying?.durationSec ?? 0;
      return dur > 0 ? Math.min(raw, dur) : raw;
    };

    if (!tvSoundEnabled) {
      setElapsedSec(compute());
    }
    if (!playback.isPlaying || tvSoundEnabled) return;

    const timer = setInterval(() => setElapsedSec(compute()), 250);
    return () => clearInterval(timer);
  }, [snapshot?.playback, serverTimeOffsetMs, tvSoundEnabled]);

  if (needsPasscode) {
    return (
      <main className="fixed inset-0 flex h-dvh w-screen items-center justify-center bg-zinc-950 p-6">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            connectTv(passcodeInput.trim());
          }}
          className="flex w-full max-w-sm flex-col gap-4 rounded-2xl border border-zinc-800 bg-zinc-900/80 p-6"
        >
          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-amber-400">
            <KeyRound className="h-3.5 w-3.5" /> Private Room {roomCode}
          </p>
          <h1 className="text-xl font-bold text-white">Enter PIN for TV Display</h1>
          {error && (
            <p className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
              {error}
            </p>
          )}
          <input
            type="password"
            inputMode="numeric"
            maxLength={6}
            placeholder="4-digit PIN"
            value={passcodeInput}
            onChange={(e) => setPasscodeInput(e.target.value)}
            autoFocus
            className="rounded-xl border border-zinc-700 bg-zinc-950 px-3.5 py-2.5 text-center font-mono text-lg tracking-widest text-white outline-none focus:border-violet-500"
          />
          <button
            type="submit"
            className="rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-violet-500"
          >
            Unlock TV Display
          </button>
        </form>
      </main>
    );
  }

  if (!snapshot) {
    return (
      <main className="fixed inset-0 flex h-dvh w-screen items-center justify-center bg-zinc-950 p-6 text-center">
        <p className="text-lg font-semibold text-zinc-300 sm:text-2xl">
          {error ?? `Connecting TV Display to ${roomCode}...`}
        </p>
      </main>
    );
  }

  const nowPlaying = snapshot.playback.nowPlaying;
  const durationSec = nowPlaying?.durationSec ?? 0;
  const progressPct = durationSec > 0 ? Math.min(100, (elapsedSec / durationSec) * 100) : 0;
  const upNextTop3 = snapshot.queue.slice(0, 3);
  const onlineCount = snapshot.participants.filter((p) => p.isConnected).length;
  const topDj = [...snapshot.participants]
    .filter((p) => p.karmaScore > 0)
    .sort((a, b) => b.karmaScore - a.karmaScore)[0];
  const recentChats = (snapshot.chatMessages ?? []).slice(-3);

  return (
    <main className="fixed inset-0 flex h-dvh w-screen flex-col justify-between gap-2 overflow-hidden bg-gradient-to-br from-zinc-950 via-violet-950/30 to-zinc-950 p-2.5 sm:gap-3 sm:p-4 lg:p-5">
      {/* Subtle blurred album-art backdrop */}
      {nowPlaying && (
        <div
          className="pointer-events-none absolute inset-0 bg-cover bg-center opacity-15 blur-3xl transition-all duration-1000"
          style={{ backgroundImage: `url(${nowPlaying.thumbnailUrl})` }}
        />
      )}

      {/* Top Bar: Room Info + Controls (Left), Centered HamroDhun Brand (Middle), Larger QR (Right) */}
      <header className="relative z-10 grid shrink-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 sm:gap-3 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
        {/* Left: Room Name, Stats & Controls */}
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-violet-600/25 text-violet-300 ring-1 ring-violet-500/40 sm:h-8 sm:w-8">
              <Music2 className="h-4 w-4" />
            </span>
            <h1 className="truncate text-sm font-bold tracking-tight text-white sm:text-base lg:text-lg">
              {snapshot.room.name}
            </h1>
            <span className="flex items-center gap-1 rounded-full bg-zinc-900/80 px-2 py-0.5 text-[11px] font-medium text-zinc-200 ring-1 ring-zinc-800 sm:px-2.5 sm:py-0.5 sm:text-xs">
              <Users className="h-3 w-3 text-emerald-400 sm:h-3.5 sm:w-3.5" /> {onlineCount}
            </span>
            {topDj && (
              <span className="hidden items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-medium text-amber-300 ring-1 ring-amber-500/30 xl:flex">
                <Crown className="h-3.5 w-3.5" /> {topDj.nickname} ({topDj.karmaScore})
              </span>
            )}
          </div>

          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 sm:mt-2 sm:gap-2">
            <button
              type="button"
              onClick={() => setTvSoundEnabled((s) => !s)}
              disabled={!nowPlaying}
              className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 transition disabled:opacity-40 sm:px-3 sm:text-xs ${
                tvSoundEnabled
                  ? "bg-emerald-500/20 text-emerald-200 ring-emerald-400/50"
                  : "bg-zinc-900/85 text-zinc-300 ring-zinc-800 hover:bg-zinc-800"
              }`}
              title={
                tvSoundEnabled
                  ? "TV speakers active (click to mute TV)"
                  : "Enable synced audio on this TV screen"
              }
            >
              {tvSoundEnabled ? (
                <>
                  <Volume2 className="h-3.5 w-3.5 text-emerald-400" />
                  <span>TV Sound: On</span>
                </>
              ) : (
                <>
                  <VolumeX className="h-3.5 w-3.5 text-zinc-400" />
                  <span>TV Sound: Off</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                setShowLyrics((s) => {
                  const next = !s;
                  if (!next && focusedPane === "lyrics") setFocusedPane("none");
                  return next;
                });
              }}
              disabled={!nowPlaying}
              className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 transition disabled:opacity-40 sm:px-3 sm:text-xs ${
                showLyrics
                  ? "bg-violet-600/30 text-violet-200 ring-violet-400/50"
                  : "bg-zinc-900/85 text-zinc-300 ring-zinc-800 hover:bg-zinc-800"
              }`}
            >
              <Mic2 className="h-3.5 w-3.5" />
              <span>{showLyrics ? "Lyrics: On" : "Lyrics: Off"}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setCinemaMode((c) => !c);
                setFocusedPane("none");
              }}
              disabled={!nowPlaying}
              className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 transition disabled:opacity-40 sm:px-3 sm:text-xs ${
                cinemaMode
                  ? "bg-fuchsia-600/30 text-fuchsia-200 ring-fuchsia-400/50"
                  : "bg-zinc-900/85 text-zinc-300 ring-zinc-800 hover:bg-zinc-800"
              }`}
              title="Cinema Mode (Full-screen video)"
            >
              <Maximize2 className="h-3.5 w-3.5" />
              <span>Cinema</span>
            </button>
          </div>
        </div>

        {/* Center: Prominent HamroDhun Branding + 1-line Description */}
        <div className="hidden flex-col items-center justify-center px-2 text-center md:flex">
          <div className="text-2xl font-extrabold tracking-tight text-white lg:text-4xl">
            Hamro<span className="text-violet-400">Dhun</span>
          </div>
          <p className="mt-0.5 text-[11px] text-zinc-400 lg:text-xs">
            हाम्रो धुन · Collaborative YouTube Jukebox — Scan &amp; Vote Live
          </p>
        </div>

        {/* Right: Larger, High-Contrast Scan-to-Join QR Card */}
        <div className="flex shrink-0 items-center justify-self-end gap-2.5 rounded-2xl border border-zinc-700/90 bg-zinc-900/90 px-2.5 py-2 shadow-xl backdrop-blur-md sm:gap-3.5 sm:px-3.5 sm:py-2.5">
          {joinUrl && (
            <>
              <div className="rounded-xl bg-white p-1.5 sm:hidden">
                <QRCodeSVG value={joinUrl} size={64} level="M" />
              </div>
              <div className="hidden rounded-xl bg-white p-2 sm:block lg:hidden">
                <QRCodeSVG value={joinUrl} size={88} level="M" />
              </div>
              <div className="hidden rounded-xl bg-white p-2 lg:block">
                <QRCodeSVG value={joinUrl} size={108} level="M" />
              </div>
            </>
          )}
          <div className="[@media(max-height:430px)]:hidden">
            <p className="text-[10px] font-semibold uppercase tracking-widest text-violet-400 sm:text-xs">
              Scan to Join
            </p>
            <p className="font-mono text-base font-extrabold tracking-wider text-white sm:text-xl lg:text-2xl">
              {roomCode}
            </p>
            <p className="hidden text-[11px] text-zinc-400 sm:block">No login needed</p>
          </div>
        </div>
      </header>

      {/* Mobile Centered Brand Strip (visible on < md where header is 2-column) */}
      <div className="relative z-10 -mt-1 text-center md:hidden [@media(max-height:430px)]:hidden">
        <span className="text-base font-extrabold tracking-tight text-white">
          Hamro<span className="text-violet-400">Dhun</span>
        </span>
        <span className="ml-1.5 text-[11px] text-zinc-400">· Collaborative Jukebox</span>
      </div>

      {/* Floating Mystery Reveal Toast */}
      {mysteryBanner && (
        <div className="pointer-events-none absolute left-1/2 top-20 z-30 -translate-x-1/2 rounded-full border border-fuchsia-500/50 bg-zinc-950/90 px-5 py-2 text-center text-xs font-semibold text-fuchsia-200 shadow-2xl backdrop-blur-md sm:text-sm">
          {mysteryBanner}
        </div>
      )}

      {/* Center Stage: Strict 50/50 Split (Now Playing | Lyrics) or Fullscreen Focused Pane */}
      <section className="relative z-10 flex min-h-0 flex-1 overflow-hidden">
        {nowPlaying ? (
          <div
            className={`grid h-full w-full min-h-0 gap-3 sm:gap-4 lg:gap-5 ${
              focusedPane === "none" && showLyrics
                ? "grid-cols-1 grid-rows-[auto_minmax(0,1fr)] sm:grid-cols-2 sm:grid-rows-1"
                : "grid-cols-1"
            }`}
          >
            {/* Left 50% (or 100% in Video Fullscreen): Now Playing
                Kept mounted (visually collapsed) during Lyrics fullscreen so TV YouTube audio never pauses.
                NOTE: Omit backdrop-blur-md during cinemaMode so CSS backdrop-filter does not trap fixed inset-0! */}
            <div
              className={
                focusedPane === "lyrics"
                  ? "pointer-events-none absolute h-px w-px overflow-hidden opacity-0"
                  : cinemaMode
                    ? "flex h-full min-h-0 flex-col justify-center"
                    : "relative flex h-full min-h-0 flex-col justify-center overflow-hidden rounded-2xl border border-zinc-800/80 bg-zinc-950/60 p-3 backdrop-blur-md sm:p-4 lg:p-5"
              }
            >
                <div className="mb-1.5 flex shrink-0 items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-violet-600/25 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-widest text-violet-300 ring-1 ring-violet-500/40">
                      Now Playing
                    </span>
                    <span className="text-[11px] text-zinc-400">
                      {snapshot.playback.isPlaying ? "Live" : "Paused"}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setFocusedPane((p) => (p === "video" ? "none" : "video"))}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-zinc-900 text-zinc-300 ring-1 ring-zinc-700/80 transition hover:bg-violet-600 hover:text-white"
                    title={focusedPane === "video" ? "Exit fullscreen video" : "Fullscreen video"}
                    aria-label={
                      focusedPane === "video" ? "Exit fullscreen video" : "Fullscreen video"
                    }
                  >
                    {focusedPane === "video" ? (
                      <Minimize2 className="h-3.5 w-3.5" />
                    ) : (
                      <Maximize2 className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>

                <div className="flex min-h-0 flex-1 flex-col justify-center gap-2.5 sm:gap-3">
                  {/* Media: Synced YouTube Player when TV Sound ON, else crisp album artwork.
                      Switches to true edge-to-edge fixed Cinema Mode without unmounting player */}
                  <div
                    className={
                      cinemaMode
                        ? "fixed inset-0 z-50 flex flex-col bg-black"
                        : `mx-auto w-full overflow-hidden rounded-xl ${
                            focusedPane === "video" ? "max-w-4xl" : "max-w-2xl"
                          }`
                    }
                  >
                    {cinemaMode && (
                      <div className="absolute inset-x-0 top-0 z-20 flex items-center justify-between gap-3 bg-gradient-to-b from-black/85 via-black/45 to-transparent px-5 py-3.5">
                        <div className="min-w-0">
                          <p className="text-[11px] font-bold uppercase tracking-widest text-violet-400">
                            HamroDhun · {roomCode}
                          </p>
                          <p className="truncate text-base font-bold text-white sm:text-lg">
                            {nowPlaying.title}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setCinemaSubtitles((s) => !s)}
                            className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold ring-1 backdrop-blur-md transition ${
                              cinemaSubtitles
                                ? "bg-violet-600/35 text-violet-200 ring-violet-400/50"
                                : "bg-zinc-900/80 text-zinc-200 ring-white/15 hover:bg-zinc-800"
                            }`}
                            title={cinemaSubtitles ? "Hide karaoke subtitles" : "Show karaoke subtitles"}
                          >
                            <Mic2 className="h-3.5 w-3.5" />
                            <span className="hidden sm:inline">Lyrics</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setTvSoundEnabled((s) => !s)}
                            className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold ring-1 backdrop-blur-md transition ${
                              tvSoundEnabled
                                ? "bg-emerald-500/25 text-emerald-200 ring-emerald-400/50"
                                : "bg-zinc-900/80 text-zinc-200 ring-white/15 hover:bg-zinc-800"
                            }`}
                          >
                            {tvSoundEnabled ? (
                              <>
                                <Volume2 className="h-3.5 w-3.5 text-emerald-400" />
                                <span>Sound: On</span>
                              </>
                            ) : (
                              <>
                                <VolumeX className="h-3.5 w-3.5 text-zinc-400" />
                                <span>Sound: Off</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => setCinemaMode(false)}
                            className="flex items-center gap-1.5 rounded-full bg-violet-600/90 px-3.5 py-1.5 text-xs font-semibold text-white shadow-lg backdrop-blur-md transition hover:bg-violet-500"
                            title="Exit Cinema Mode (Esc)"
                          >
                            <Minimize2 className="h-3.5 w-3.5" />
                            <span>Exit Cinema</span>
                          </button>
                        </div>
                      </div>
                    )}

                    <div className={cinemaMode ? "h-full w-full flex-1" : "w-full"}>
                      {tvSoundEnabled ? (
                        <YouTubePlayer
                          key="tv_synced_audio"
                          mode="synced_guest"
                          initialUnlocked
                          hideMobileControls
                          cinemaMode={cinemaMode}
                          fullWidth
                          videoId={nowPlaying.youtubeVideoId}
                          trackTitle={nowPlaying.title}
                          trackArtist={nowPlaying.channelName}
                          trackThumbnail={nowPlaying.thumbnailUrl}
                          isPlaying={snapshot.playback.isPlaying}
                          offsetSec={snapshot.playback.offsetSec}
                          startedAtServerMs={snapshot.playback.startedAtServerMs}
                          serverTimeOffsetMs={serverTimeOffsetMs}
                          skipSegments={nowPlaying.skipSegments}
                          sponsorBlockEnabled={snapshot.room.settings.sponsorBlockEnabled}
                          smoothFadeEnabled={snapshot.room.settings.smoothFadeEnabled}
                          onTimeUpdate={(t) => setElapsedSec(t)}
                        />
                      ) : (
                        <img
                          src={nowPlaying.thumbnailUrl}
                          alt={nowPlaying.title}
                          className={
                            cinemaMode
                              ? "h-full w-full object-contain"
                              : `mx-auto aspect-video rounded-xl object-cover shadow-2xl ring-1 ring-white/10 ${
                                  focusedPane === "video"
                                    ? "max-h-[54dvh] w-auto"
                                    : showLyrics
                                      ? "max-h-[19dvh] w-auto sm:max-h-[28dvh] lg:max-h-[32dvh]"
                                      : "max-h-[28dvh] w-auto sm:max-h-[40dvh]"
                                }`
                          }
                        />
                      )}
                    </div>

                    {cinemaMode && cinemaSubtitles && (
                      <CinemaLyricsOverlay
                        title={nowPlaying.title}
                        channelName={nowPlaying.channelName}
                        elapsedSec={elapsedSec}
                      />
                    )}

                    {cinemaMode && upNextTop3[0] && (
                      <div className="pointer-events-none absolute bottom-3 right-4 z-20 hidden max-w-sm items-center gap-2 rounded-full border border-white/15 bg-black/70 px-3.5 py-1 text-xs text-zinc-200 backdrop-blur-md sm:flex">
                        <span className="shrink-0 font-semibold text-violet-300">Up Next:</span>
                        <span className="truncate">{upNextTop3[0].title}</span>
                      </div>
                    )}
                  </div>

                  {/* Track Info */}
                  <div className="min-w-0 shrink-0">
                    <h2 className="line-clamp-2 text-base font-extrabold leading-snug tracking-tight text-white sm:text-xl lg:text-2xl">
                      {nowPlaying.title}
                    </h2>
                    <p className="mt-0.5 truncate text-xs text-zinc-300 sm:text-sm">
                      {nowPlaying.channelName} ·{" "}
                      <span className="text-zinc-400">
                        {nowPlaying.isAutoDj
                          ? "🤖 Auto-DJ"
                          : `Queued by ${nowPlaying.addedByNickname}`}
                      </span>
                    </p>

                    {nowPlaying.dedication && (
                      <p className="mt-1.5 inline-flex max-w-full items-center gap-1.5 rounded-full bg-pink-500/20 px-2.5 py-0.5 text-[11px] font-medium text-pink-200 ring-1 ring-pink-500/40 [@media(max-height:460px)]:hidden">
                        <MessageSquareHeart className="h-3 w-3 shrink-0" />
                        <span className="truncate">&ldquo;{nowPlaying.dedication}&rdquo;</span>
                      </p>
                    )}

                    {durationSec > 0 && (
                      <div className="mt-2 sm:mt-2.5">
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800/90">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-violet-500 to-fuchsia-500 transition-all duration-300"
                            style={{ width: `${progressPct}%` }}
                          />
                        </div>
                        <div className="mt-1 flex justify-between font-mono text-[10px] text-zinc-400 sm:text-[11px]">
                          <span>{formatDuration(elapsedSec)}</span>
                          <span>{formatDuration(durationSec)}</span>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>

            {/* Right 50% (or 100% in Lyrics Fullscreen): Synced Karaoke Lyrics */}
            {showLyrics && focusedPane !== "video" && (
              <div className="h-full min-h-0 w-full overflow-hidden">
                <LyricsPanel
                  title={nowPlaying.title}
                  channelName={nowPlaying.channelName}
                  elapsedSec={elapsedSec}
                  variant="tv"
                  isFullscreen={focusedPane === "lyrics"}
                  onToggleFullscreen={() =>
                    setFocusedPane((p) => (p === "lyrics" ? "none" : "lyrics"))
                  }
                />
              </div>
            )}
          </div>
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/40 p-6 text-center">
            <h2 className="text-xl font-bold text-zinc-200 sm:text-3xl">Waiting for the first track...</h2>
            <p className="mt-2 text-sm text-zinc-400 sm:text-base">
              Scan the QR code or enter{" "}
              <span className="font-mono font-semibold text-violet-400">{roomCode}</span> to queue
              the first song!
            </p>
          </div>
        )}
      </section>

      {/* Bottom Dock: Up Next (Left) + Live Chat Messages (Right) — hidden while a pane is fullscreen */}
      {focusedPane === "none" && (
      <footer className="relative z-10 grid shrink-0 grid-cols-1 gap-2 border-t border-zinc-800/80 pt-2 sm:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] sm:gap-3 sm:pt-2.5 [@media(max-height:420px)]:hidden">
        {/* Up Next Strip */}
        <div className="min-w-0">
          <div className="mb-1 flex items-center justify-between">
            <p className="text-[10px] font-semibold uppercase tracking-widest text-zinc-400 sm:text-[11px]">
              Up Next ({snapshot.queue.length})
            </p>
          </div>
          {upNextTop3.length === 0 ? (
            <p className="truncate rounded-xl border border-zinc-800/70 bg-zinc-900/60 px-3 py-2 text-xs text-zinc-500">
              Queue is empty — scan the QR code to add the next song!
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
              {upNextTop3.map((item, idx) => (
                <div
                  key={item.id}
                  className={`${
                    idx > 0 ? "hidden sm:flex" : "flex"
                  } ${idx > 1 ? "sm:hidden lg:flex" : ""} items-center gap-2 rounded-xl border border-zinc-800/90 bg-zinc-900/80 p-1.5 backdrop-blur-md sm:p-2`}
                >
                  <span className="w-5 shrink-0 text-center font-mono text-xs font-bold text-violet-400">
                    #{idx + 2}
                  </span>
                  <img
                    src={item.thumbnailUrl}
                    alt={item.title}
                    className="h-8 w-12 shrink-0 rounded-md object-cover sm:h-9 sm:w-14"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-white">{item.title}</p>
                    <p className="truncate text-[10px] text-zinc-400">{item.addedByNickname}</p>
                  </div>
                  <span
                    className={`shrink-0 rounded-md bg-zinc-950/80 px-1.5 py-0.5 font-mono text-[11px] font-bold ring-1 ring-zinc-800 ${
                      item.netVotes > 0
                        ? "text-emerald-400"
                        : item.netVotes < 0
                          ? "text-rose-400"
                          : "text-zinc-400"
                    }`}
                  >
                    {item.netVotes > 0 ? `+${item.netVotes}` : item.netVotes}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Live Room Chat Feed */}
        <div className="min-w-0 rounded-xl border border-zinc-800/80 bg-zinc-900/75 px-3 py-1.5 backdrop-blur-md sm:py-2">
          <div className="mb-1 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-widest text-violet-400 sm:text-[11px]">
            <MessageCircle className="h-3 w-3" />
            <span>Live Chat</span>
          </div>
          {recentChats.length === 0 ? (
            <p className="truncate text-[11px] text-zinc-500">
              No chat messages yet — say hi from your phone!
            </p>
          ) : (
            <ul className="space-y-0.5">
              {recentChats.map((msg, idx) => (
                <li
                  key={msg.id}
                  className={`${
                    idx < recentChats.length - 1 ? "hidden sm:flex" : "flex"
                  } items-baseline gap-1.5 text-[11px] leading-snug sm:text-xs`}
                >
                  {msg.isSystem ? (
                    <span className="truncate text-zinc-400">{msg.text}</span>
                  ) : (
                    <>
                      <span className="shrink-0 font-semibold text-violet-300">
                        {msg.nickname}:
                      </span>
                      <span className="truncate text-zinc-200">{msg.text}</span>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </footer>
      )}

      <FloatingReactionsOverlay items={reactions} />
      {wrapped && <PartyWrappedModal wrapped={wrapped} />}
    </main>
  );
}
