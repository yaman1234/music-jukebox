"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { io, type Socket } from "socket.io-client";
import { QRCodeSVG } from "qrcode.react";
import {
  Crown,
  KeyRound,
  Maximize2,
  MessageSquareHeart,
  Mic2,
  Minimize2,
  Music2,
  Sparkles,
  Star,
  Users,
  Volume2,
  VolumeX,
  Wifi,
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
import { resolvePromoSlides, resolveVenueTheme } from "@/lib/venueTheme";

const SERVER_URL = process.env.NEXT_PUBLIC_SERVER_URL ?? "http://localhost:4000";

function formatClock(date: Date): string {
  return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

export default function TvDisplayPage() {
  const params = useParams<{ code: string }>();
  const roomCode = (params.code ?? "").toUpperCase();

  const socketRef = useRef<Socket<ServerToClientEvents, ClientToServerEvents> | null>(null);
  const controlsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevTrackIdRef = useRef<string | null>(null);

  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null);
  const [serverTimeOffsetMs, setServerTimeOffsetMs] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [reactions, setReactions] = useState<FloatingReactionItem[]>([]);
  const [wrapped, setWrapped] = useState<WrappedSummary | null>(null);
  const [mysteryBanner, setMysteryBanner] = useState<string | null>(null);
  const [showLyrics, setShowLyrics] = useState(false);
  const [tvSoundEnabled, setTvSoundEnabled] = useState(false);
  const [cinemaMode, setCinemaMode] = useState(false);
  const [cinemaSubtitles, setCinemaSubtitles] = useState(true);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [needsPasscode, setNeedsPasscode] = useState(false);
  const [passcodeInput, setPasscodeInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [joinUrl, setJoinUrl] = useState("");
  const [promoIndex, setPromoIndex] = useState(0);
  const [qrMode, setQrMode] = useState<"music" | "review">("music");
  const [clockText, setClockText] = useState(() => formatClock(new Date()));
  const [interstitialSlideIdx, setInterstitialSlideIdx] = useState<number | null>(null);
  const [logoFailed, setLogoFailed] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined") {
      setJoinUrl(`${window.location.origin}/room/${roomCode}`);
    }
  }, [roomCode]);

  // Live local clock (updates every 15s)
  useEffect(() => {
    setClockText(formatClock(new Date()));
    const timer = setInterval(() => setClockText(formatClock(new Date())), 15_000);
    return () => clearInterval(timer);
  }, []);

  // Auto-hide the floating controls dock after 3.5s of mouse/touch inactivity
  const revealControls = useCallback(() => {
    setControlsVisible(true);
    if (controlsTimerRef.current) clearTimeout(controlsTimerRef.current);
    controlsTimerRef.current = setTimeout(() => {
      setControlsVisible(false);
    }, 3500);
  }, []);

  useEffect(() => {
    revealControls();
    return () => {
      if (controlsTimerRef.current) clearTimeout(controlsTimerRef.current);
    };
  }, [revealControls]);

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
            prevTrackIdRef.current = res.data.snapshot.playback.nowPlaying?.id ?? null;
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

      socket.on("room:settings_updated", ({ playbackMode, votingMode, settings, hasStaffPin }) => {
        setLogoFailed(false);
        setSnapshot((prev) =>
          prev
            ? {
                ...prev,
                room: {
                  ...prev.room,
                  playbackMode,
                  votingMode,
                  settings,
                  hasStaffPin: hasStaffPin !== undefined ? hasStaffPin : prev.room.hasStaffPin,
                },
              }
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

  useEffect(() => {
    if (!cinemaMode && interstitialSlideIdx === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setCinemaMode(false);
        setInterstitialSlideIdx(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [cinemaMode, interstitialSlideIdx]);

  // Wall-clock elapsed timer when TV Sound is OFF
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

  const promoSlides = snapshot ? resolvePromoSlides(snapshot.room.settings) : [];

  // Rotate promo cards every 8s
  useEffect(() => {
    setPromoIndex(0);
    if (promoSlides.length <= 1) return;
    const interval = setInterval(() => {
      setPromoIndex((i) => (i + 1) % promoSlides.length);
    }, 8000);
    return () => clearInterval(interval);
  }, [promoSlides.length]);

  // Rotate QR between Music Request & Google Review/Instagram every 15s when reviewUrl is set
  const reviewUrl = snapshot?.room.settings.venueReviewUrl?.trim() || "";
  useEffect(() => {
    setQrMode("music");
    if (!reviewUrl) return;
    const interval = setInterval(() => {
      setQrMode((m) => (m === "music" ? "review" : "music"));
    }, 15_000);
    return () => clearInterval(interval);
  }, [reviewUrl]);

  // Between-song 8-second full-screen promo interstitial
  const currentTrackId = snapshot?.playback.nowPlaying?.id ?? null;
  const interstitialEnabled = Boolean(snapshot?.room.settings.venueInterstitialEnabled);
  useEffect(() => {
    if (!currentTrackId) {
      prevTrackIdRef.current = null;
      return;
    }
    if (
      prevTrackIdRef.current &&
      prevTrackIdRef.current !== currentTrackId &&
      interstitialEnabled &&
      promoSlides.length > 0 &&
      !cinemaMode
    ) {
      const nextIdx = promoIndex % promoSlides.length;
      setInterstitialSlideIdx(nextIdx);
      const timer = setTimeout(() => {
        setInterstitialSlideIdx(null);
      }, 8000);
      prevTrackIdRef.current = currentTrackId;
      return () => clearTimeout(timer);
    }
    prevTrackIdRef.current = currentTrackId;
  }, [currentTrackId, interstitialEnabled, promoSlides.length, cinemaMode]); // eslint-disable-line react-hooks/exhaustive-deps

  if (needsPasscode) {
    return (
      <main className="fixed inset-0 flex h-dvh w-screen items-center justify-center bg-zinc-950 p-6">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            connectTv(passcodeInput.trim());
          }}
          className="flex w-full max-w-sm flex-col gap-4 rounded-2xl border border-white/10 bg-zinc-900/80 p-6 backdrop-blur-xl"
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
  const upNextTop2 = snapshot.queue.slice(0, 2);
  const onlineCount = snapshot.participants.filter((p) => p.isConnected).length;
  const topDj = [...snapshot.participants]
    .filter((p) => p.karmaScore > 0)
    .sort((a, b) => b.karmaScore - a.karmaScore)[0];

  const settings = snapshot.room.settings;
  const theme = resolveVenueTheme(settings);
  const venueName = settings.venueName?.trim() || "";
  const venueTagline = settings.venueTagline?.trim() || "";
  const venueSocialHandle = settings.venueSocialHandle?.trim() || "";
  const venueLogoUrl = !logoFailed ? settings.venueLogoUrl?.trim() || "" : "";
  const venueWifiName = settings.venueWifiName?.trim() || "";
  const venueWifiPassword = settings.venueWifiPassword?.trim() || "";
  const venueBannerText = settings.venueBannerText?.trim() || "";
  const venueBannerStyle = settings.venueBannerStyle ?? "marquee";
  const activeSlide = promoSlides.length > 0 ? promoSlides[promoIndex % promoSlides.length] : null;
  const interstitialSlide =
    interstitialSlideIdx !== null && promoSlides[interstitialSlideIdx]
      ? promoSlides[interstitialSlideIdx]
      : null;

  const activeQrUrl = qrMode === "review" && reviewUrl ? reviewUrl : joinUrl;
  const isReviewQr = qrMode === "review" && Boolean(reviewUrl);

  return (
    <main
      onMouseMove={revealControls}
      onTouchStart={revealControls}
      className={`fixed inset-0 h-dvh w-screen overflow-hidden select-none ${theme.pageBg} ${theme.textPrimary}`}
    >
      {/* Full-Bleed Cinematic Ambient Backdrop */}
      {nowPlaying ? (
        <div
          className={`pointer-events-none absolute inset-0 scale-110 bg-cover bg-center blur-3xl saturate-150 transition-all duration-1000 ${
            theme.isLight ? "opacity-20" : "opacity-45"
          }`}
          style={{ backgroundImage: `url(${nowPlaying.thumbnailUrl})` }}
        />
      ) : null}
      <div className={`pointer-events-none absolute inset-0 bg-gradient-to-br ${theme.overlayGradient}`} />
      <div
        className="pointer-events-none absolute -left-32 -top-32 h-[34rem] w-[34rem] rounded-full opacity-25 blur-[140px]"
        style={{ backgroundColor: theme.brandHex }}
      />
      <div
        className="pointer-events-none absolute -bottom-40 -right-24 h-[32rem] w-[32rem] rounded-full opacity-18 blur-[140px]"
        style={{ backgroundColor: theme.brandHex }}
      />

      {/* Auto-Hiding Floating Controls Pill */}
      {!cinemaMode && (
        <div
          className={`fixed left-1/2 top-3.5 z-40 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-white/15 bg-black/80 px-2.5 py-1.5 text-white shadow-2xl backdrop-blur-xl transition-opacity duration-500 ${
            controlsVisible ? "opacity-100" : "pointer-events-none opacity-0"
          }`}
        >
          <button
            type="button"
            onClick={() => setTvSoundEnabled((s) => !s)}
            disabled={!nowPlaying}
            className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ring-1 transition disabled:opacity-40 ${
              tvSoundEnabled
                ? "bg-emerald-500/25 text-emerald-200 ring-emerald-400/50"
                : "bg-white/10 text-white/85 ring-white/15 hover:bg-white/20"
            }`}
          >
            {tvSoundEnabled ? (
              <>
                <Volume2 className="h-3.5 w-3.5 text-emerald-400" />
                <span>Sound: On</span>
              </>
            ) : (
              <>
                <VolumeX className="h-3.5 w-3.5 text-white/60" />
                <span>Sound: Off</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => setShowLyrics((s) => !s)}
            disabled={!nowPlaying}
            className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ring-1 transition disabled:opacity-40 ${
              showLyrics
                ? "bg-white/25 text-white ring-white/40"
                : "bg-white/10 text-white/85 ring-white/15 hover:bg-white/20"
            }`}
          >
            <Mic2 className="h-3.5 w-3.5" />
            <span>{showLyrics ? "Lyrics: On" : "Lyrics"}</span>
          </button>

          <button
            type="button"
            onClick={() => setCinemaMode(true)}
            disabled={!nowPlaying}
            className="flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-white/85 ring-1 ring-white/15 transition hover:bg-white/20 disabled:opacity-40"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            <span>Cinema</span>
          </button>
        </div>
      )}

      {/* Floating Mystery Reveal Toast */}
      {mysteryBanner && (
        <div className="pointer-events-none fixed left-1/2 top-16 z-30 -translate-x-1/2 rounded-full border border-fuchsia-400/40 bg-black/85 px-6 py-2 text-center text-sm font-semibold text-fuchsia-200 shadow-2xl backdrop-blur-xl">
          {mysteryBanner}
        </div>
      )}

      {/* Main 2-Zone Commercial Signage Grid + Optional Animated Custom Message Banner (Zero-Scroll) */}
      <div className="relative z-10 flex h-full w-full flex-col gap-3 p-4 sm:p-6 lg:gap-4 lg:p-8 xl:gap-5 xl:p-10">
      <div className="grid min-h-0 flex-1 w-full grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.68fr)_minmax(340px,1fr)] lg:gap-7 xl:gap-10">
        {/* LEFT ZONE (~63%): Pure Cinematic Music Stage */}
        <section className="flex min-h-0 flex-col justify-between gap-4">
          {/* Minimal Top Status Bar with Animated Equalizer + Live Local Clock */}
          <div className="flex shrink-0 items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span
                className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-bold uppercase tracking-widest backdrop-blur-md ${theme.cardBg} ${theme.cardBorder}`}
              >
                {nowPlaying && snapshot.playback.isPlaying ? (
                  <span className="flex h-3 items-end gap-[2px]" aria-hidden="true">
                    <span
                      className="animate-eq-1 h-full w-[2.5px] origin-bottom rounded-full"
                      style={{ backgroundColor: theme.brandHex }}
                    />
                    <span
                      className="animate-eq-2 h-full w-[2.5px] origin-bottom rounded-full"
                      style={{ backgroundColor: theme.brandHex }}
                    />
                    <span
                      className="animate-eq-3 h-full w-[2.5px] origin-bottom rounded-full"
                      style={{ backgroundColor: theme.brandHex }}
                    />
                    <span
                      className="animate-eq-4 h-full w-[2.5px] origin-bottom rounded-full"
                      style={{ backgroundColor: theme.brandHex }}
                    />
                  </span>
                ) : (
                  <span className="h-2 w-2 rounded-full bg-current opacity-40" />
                )}
                <span>
                  {nowPlaying
                    ? snapshot.playback.isPlaying
                      ? "Now Playing"
                      : "Paused"
                    : "Ready"}
                </span>
              </span>
              <span className={`hidden text-sm font-medium sm:inline ${theme.textSecondary}`}>
                {snapshot.room.name}
              </span>
            </div>

            <div className="flex items-center gap-2.5">
              {topDj && (
                <span className="hidden items-center gap-1.5 rounded-full bg-amber-500/15 px-3 py-1 text-xs font-semibold text-amber-500 ring-1 ring-amber-500/30 xl:inline-flex">
                  <Crown className="h-3.5 w-3.5" />
                  Top DJ: {topDj.nickname}
                </span>
              )}
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${theme.cardBg} ${theme.cardBorder} ${theme.textSecondary}`}
              >
                <Users className="h-3.5 w-3.5 text-emerald-500" />
                {onlineCount} live
              </span>
              <span
                className={`rounded-full border px-3 py-1 font-mono text-xs font-bold ${theme.cardBg} ${theme.cardBorder}`}
              >
                {clockText}
              </span>
            </div>
          </div>

          {/* Centerpiece: Now Playing Artwork/Video + Oversized Typography */}
          {nowPlaying ? (
            <div className="flex min-h-0 flex-1 flex-col justify-center gap-4 lg:gap-5">
              <div
                className={
                  showLyrics
                    ? "grid min-h-0 flex-1 grid-cols-1 gap-4 md:grid-cols-2 md:items-center"
                    : "flex min-h-0 flex-1 flex-col justify-center gap-4 lg:gap-5"
                }
              >
                {/* Media Wrapper: switches to fixed edge-to-edge Cinema Mode without unmounting player */}
                <div
                  className={
                    cinemaMode ? "fixed inset-0 z-50 flex flex-col bg-black text-white" : "w-full"
                  }
                >
                  {cinemaMode && (
                    <div className="absolute inset-x-0 top-0 z-20 flex items-center justify-between gap-3 bg-gradient-to-b from-black/85 via-black/45 to-transparent px-6 py-4">
                      <div className="min-w-0">
                        <p
                          className="text-xs font-bold uppercase tracking-widest"
                          style={{ color: theme.brandHex }}
                        >
                          {venueName || "SongSangai"} · {roomCode}
                        </p>
                        <p className="truncate text-lg font-bold text-white sm:text-xl">
                          {nowPlaying.title}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setCinemaSubtitles((s) => !s)}
                          className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold ring-1 backdrop-blur-md transition ${
                            cinemaSubtitles
                              ? "bg-white/25 text-white ring-white/40"
                              : "bg-black/60 text-white/80 ring-white/15 hover:bg-white/15"
                          }`}
                        >
                          <Mic2 className="h-3.5 w-3.5" />
                          <span>Lyrics</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setTvSoundEnabled((s) => !s)}
                          className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold ring-1 backdrop-blur-md transition ${
                            tvSoundEnabled
                              ? "bg-emerald-500/25 text-emerald-200 ring-emerald-400/50"
                              : "bg-black/60 text-white/80 ring-white/15 hover:bg-white/15"
                          }`}
                        >
                          {tvSoundEnabled ? (
                            <>
                              <Volume2 className="h-3.5 w-3.5 text-emerald-400" />
                              <span>Sound: On</span>
                            </>
                          ) : (
                            <>
                              <VolumeX className="h-3.5 w-3.5 text-white/60" />
                              <span>Sound: Off</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => setCinemaMode(false)}
                          className="flex items-center gap-1.5 rounded-full bg-white px-4 py-1.5 text-xs font-bold text-zinc-950 shadow-lg transition hover:bg-zinc-200"
                        >
                          <Minimize2 className="h-3.5 w-3.5" />
                          <span>Exit Cinema</span>
                        </button>
                      </div>
                    </div>
                  )}

                  <div className={cinemaMode ? "h-full w-full flex-1" : "w-full"}>
                    {tvSoundEnabled ? (
                      <div
                        className={
                          cinemaMode
                            ? "h-full w-full"
                            : "overflow-hidden rounded-2xl shadow-[0_24px_70px_rgba(0,0,0,0.5)] ring-1 ring-white/15"
                        }
                      >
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
                      </div>
                    ) : (
                      <div
                        className={
                          cinemaMode
                            ? "flex h-full w-full items-center justify-center"
                            : "relative overflow-hidden rounded-3xl shadow-[0_28px_80px_rgba(0,0,0,0.45)] ring-1 ring-black/10"
                        }
                      >
                        <img
                          src={nowPlaying.thumbnailUrl}
                          alt={nowPlaying.title}
                          className={
                            cinemaMode
                              ? "h-full w-full object-contain"
                              : showLyrics
                                ? "aspect-video w-full object-cover"
                                : "aspect-video max-h-[44dvh] w-full object-cover xl:max-h-[48dvh]"
                          }
                        />
                      </div>
                    )}
                  </div>

                  {cinemaMode && cinemaSubtitles && (
                    <CinemaLyricsOverlay
                      title={nowPlaying.title}
                      channelName={nowPlaying.channelName}
                      elapsedSec={elapsedSec}
                    />
                  )}

                  {cinemaMode && upNextTop2[0] && (
                    <div className="pointer-events-none absolute bottom-4 right-5 z-20 hidden max-w-sm items-center gap-2 rounded-full border border-white/15 bg-black/75 px-4 py-1.5 text-xs text-white/90 backdrop-blur-md sm:flex">
                      <span className="shrink-0 font-bold" style={{ color: theme.brandHex }}>
                        Up Next:
                      </span>
                      <span className="truncate">{upNextTop2[0].title}</span>
                    </div>
                  )}
                </div>

                {/* Optional Synced Lyrics Column when toggled ON */}
                {showLyrics && (
                  <div className="h-full max-h-[46dvh] min-h-0 overflow-hidden">
                    <LyricsPanel
                      title={nowPlaying.title}
                      channelName={nowPlaying.channelName}
                      elapsedSec={elapsedSec}
                      variant="tv"
                    />
                  </div>
                )}
              </div>

              {/* Bold, Room-Readable Track Title, Artist & Sleek Progress Bar */}
              <div className="shrink-0">
                <h1 className="line-clamp-2 text-2xl font-black leading-[1.12] tracking-tight sm:text-3xl lg:text-4xl xl:text-5xl">
                  {nowPlaying.title}
                </h1>

                <div
                  className={`mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm sm:text-base lg:text-lg ${theme.textSecondary}`}
                >
                  <span className="font-semibold">{nowPlaying.channelName}</span>
                  <span className="opacity-35">•</span>
                  <span className={theme.textMuted}>
                    {nowPlaying.isAutoDj
                      ? "Auto-DJ Selection"
                      : `Requested by ${nowPlaying.addedByNickname}`}
                  </span>
                  {nowPlaying.dedication && (
                    <span className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-pink-500/20 px-3 py-0.5 text-xs font-medium text-pink-400 ring-1 ring-pink-400/30">
                      <MessageSquareHeart className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">&ldquo;{nowPlaying.dedication}&rdquo;</span>
                    </span>
                  )}
                </div>

                {durationSec > 0 && (
                  <div className="mt-3.5 lg:mt-4">
                    <div
                      className={`h-1.5 w-full overflow-hidden rounded-full ${
                        theme.isLight ? "bg-zinc-900/12" : "bg-white/15"
                      }`}
                    >
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${progressPct}%`,
                          backgroundColor: theme.brandHex,
                        }}
                      />
                    </div>
                    <div className={`mt-1.5 flex justify-between font-mono text-xs ${theme.textMuted}`}>
                      <span>{formatDuration(elapsedSec)}</span>
                      <span>{formatDuration(durationSec)}</span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div
              className={`flex min-h-0 flex-1 flex-col items-center justify-center rounded-3xl border border-dashed p-8 text-center backdrop-blur-xl ${theme.cardBg} ${theme.cardBorder}`}
            >
              <Music2 className="mb-4 h-12 w-12" style={{ color: theme.brandHex }} />
              <h1 className="text-2xl font-black tracking-tight sm:text-4xl">
                You&apos;re the DJ Tonight
              </h1>
              <p className={`mt-2 max-w-md text-sm sm:text-base ${theme.textSecondary}`}>
                Scan the QR code to queue the first song and shape the vibe.
              </p>
            </div>
          )}

          {/* Minimal Up Next Strip (2 tracks max) */}
          <div className="shrink-0 [@media(max-height:460px)]:hidden">
            <div className="mb-2 flex items-center justify-between">
              <p className={`text-[11px] font-bold uppercase tracking-[0.2em] ${theme.textMuted}`}>
                Up Next {snapshot.queue.length > 0 ? `· ${snapshot.queue.length} in queue` : ""}
              </p>
            </div>
            {upNextTop2.length === 0 ? (
              <div
                className={`rounded-2xl border px-4 py-3 text-sm backdrop-blur-md ${theme.cardBg} ${theme.cardBorder} ${theme.textMuted}`}
              >
                Queue is open — scan the QR code to pick what plays next.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {upNextTop2.map((item, idx) => (
                  <div
                    key={item.id}
                    className={`${
                      idx > 0 ? "hidden sm:flex" : "flex"
                    } items-center gap-3 rounded-2xl border p-2.5 backdrop-blur-xl ${theme.cardBg} ${theme.cardBorder}`}
                  >
                    <img
                      src={item.thumbnailUrl}
                      alt={item.title}
                      className="h-11 w-16 shrink-0 rounded-xl object-cover shadow-md"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold">{item.title}</p>
                      <p className={`truncate text-xs ${theme.textMuted}`}>
                        #{idx + 2} · {item.addedByNickname}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-lg px-2 py-1 font-mono text-xs font-bold ${
                        theme.isLight ? "bg-zinc-900/10" : "bg-black/40"
                      } ${
                        item.netVotes > 0
                          ? "text-emerald-500"
                          : item.netVotes < 0
                            ? "text-rose-500"
                            : theme.textMuted
                      }`}
                    >
                      {item.netVotes > 0 ? `+${item.netVotes}` : item.netVotes}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* RIGHT ZONE (~37%): Dedicated Branded Venue Signage Panel */}
        <aside
          className={`hidden min-h-0 flex-col justify-between gap-4 rounded-3xl border p-5 shadow-2xl backdrop-blur-2xl lg:flex xl:p-7 ${theme.panelBg} ${theme.panelBorder}`}
        >
          {/* 1. Venue Identity Header */}
          <div className="shrink-0">
            {venueName ? (
              <div className="flex items-center gap-3.5">
                {venueLogoUrl && (
                  <img
                    src={venueLogoUrl}
                    alt={venueName}
                    onError={() => setLogoFailed(true)}
                    className="h-14 w-14 shrink-0 rounded-2xl bg-white/10 object-contain p-1.5 ring-1 ring-current/15"
                  />
                )}
                <div className="min-w-0">
                  <h2 className="truncate text-2xl font-black tracking-tight xl:text-3xl">
                    {venueName}
                  </h2>
                  {(venueTagline || venueSocialHandle) && (
                    <p className={`mt-0.5 truncate text-xs font-medium xl:text-sm ${theme.textSecondary}`}>
                      {venueTagline}
                      {venueTagline && venueSocialHandle ? " · " : ""}
                      {venueSocialHandle && (
                        <span style={{ color: theme.brandHex }}>{venueSocialHandle}</span>
                      )}
                    </p>
                  )}
                </div>
              </div>
            ) : (
              <div>
                <h2 className="text-3xl font-black tracking-tight xl:text-4xl">
                  Song<span style={{ color: theme.brandHex }}>Sangai</span>
                </h2>
                <p className={`mt-1 text-xs font-medium xl:text-sm ${theme.textSecondary}`}>
                  Listen Together on One Shared Queue
                </p>
              </div>
            )}
          </div>

          {/* 2. Rich Visual Promo / Offer Spotlight Card */}
          <div
            key={activeSlide?.id ?? "default-promo"}
            className="animate-fade-slide shrink-0 overflow-hidden rounded-2xl border p-4 xl:p-5"
            style={{
              borderColor: `${theme.brandHex}40`,
              background: `linear-gradient(135deg, ${theme.brandHex}24 0%, ${theme.brandHex}08 100%)`,
            }}
          >
            <div className="mb-2 flex items-center justify-between gap-2">
              <span
                className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.18em]"
                style={{ color: theme.brandHex }}
              >
                <Sparkles className="h-3.5 w-3.5" />
                {activeSlide ? "Featured" : "Interactive Jukebox"}
              </span>
              <div className="flex items-center gap-1.5">
                {activeSlide?.badge && (
                  <span
                    className="rounded-full px-2.5 py-0.5 text-[11px] font-extrabold text-white shadow-sm"
                    style={{ backgroundColor: theme.brandHex }}
                  >
                    {activeSlide.badge}
                  </span>
                )}
                {promoSlides.length > 1 && (
                  <div className="ml-1 flex items-center gap-1">
                    {promoSlides.map((s, idx) => (
                      <span
                        key={s.id}
                        className="h-1.5 rounded-full transition-all duration-300"
                        style={{
                          width: idx === promoIndex % promoSlides.length ? "16px" : "6px",
                          backgroundColor:
                            idx === promoIndex % promoSlides.length
                              ? theme.brandHex
                              : "currentColor",
                          opacity: idx === promoIndex % promoSlides.length ? 1 : 0.25,
                        }}
                      />
                    ))}
                  </div>
                )}
              </div>
            </div>

            {activeSlide?.imageUrl && (
              <img
                src={activeSlide.imageUrl}
                alt={activeSlide.title}
                className="mb-2.5 aspect-[16/8] w-full rounded-xl object-cover shadow-md"
              />
            )}

            <p className="line-clamp-2 text-lg font-extrabold leading-snug tracking-tight xl:text-2xl">
              {activeSlide?.title || "Control the vibe! Request songs & upvote your favorites live."}
            </p>
            {activeSlide?.subtitle && (
              <p className={`mt-1 line-clamp-2 text-xs font-medium xl:text-sm ${theme.textSecondary}`}>
                {activeSlide.subtitle}
              </p>
            )}
          </div>

          {/* 3. Large Scan-to-Request QR Hero (alternates with Review/Social QR when configured) */}
          <div
            className={`flex min-h-0 flex-1 flex-col items-center justify-center rounded-2xl border p-4 text-center xl:p-5 ${theme.cardBg} ${theme.cardBorder}`}
          >
            {activeQrUrl && (
              <div className="rounded-2xl bg-white p-3.5 shadow-[0_16px_45px_rgba(0,0,0,0.35)]">
                <div className="hidden xl:block">
                  <QRCodeSVG value={activeQrUrl} size={160} level="M" />
                </div>
                <div className="xl:hidden">
                  <QRCodeSVG value={activeQrUrl} size={132} level="M" />
                </div>
              </div>
            )}
            <p
              className="mt-3 flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-[0.2em]"
              style={{ color: theme.brandHex }}
            >
              {isReviewQr ? (
                <>
                  <Star className="h-3.5 w-3.5" /> Love the Vibe? Follow &amp; Review
                </>
              ) : (
                "Scan to Pick the Next Song"
              )}
            </p>
            <p className="mt-1 font-mono text-2xl font-black tracking-[0.18em] xl:text-3xl">
              {isReviewQr ? venueSocialHandle || venueName || roomCode : roomCode}
            </p>
            <p className={`mt-0.5 text-xs ${theme.textMuted}`}>
              {isReviewQr ? "Scan with your phone camera" : "No app download · No login needed"}
            </p>
          </div>

          {/* 4. Free Guest Wi-Fi Card + Subtle Watermark */}
          <div className="shrink-0 space-y-2.5">
            {venueWifiName && (
              <div
                className={`flex items-center justify-between gap-3 rounded-2xl border px-4 py-2.5 ${theme.cardBg} ${theme.cardBorder}`}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <Wifi className="h-4 w-4 shrink-0" style={{ color: theme.brandHex }} />
                  <div className="min-w-0">
                    <p className={`text-[10px] font-bold uppercase tracking-widest ${theme.textMuted}`}>
                      Free Guest Wi-Fi
                    </p>
                    <p className="truncate text-sm font-bold">{venueWifiName}</p>
                  </div>
                </div>
                {venueWifiPassword && (
                  <div className="shrink-0 text-right">
                    <p className={`text-[10px] font-bold uppercase tracking-widest ${theme.textMuted}`}>
                      Password
                    </p>
                    <p className="font-mono text-sm font-bold">{venueWifiPassword}</p>
                  </div>
                )}
              </div>
            )}

            {venueName && (
              <p className={`text-center text-[10px] font-semibold uppercase tracking-[0.22em] opacity-40`}>
                Powered by SongSangai
              </p>
            )}
          </div>
        </aside>

        {/* Compact Bottom QR Strip for smaller screens (< lg) */}
        <div
          className={`flex shrink-0 items-center justify-between gap-3 rounded-2xl border px-3.5 py-2.5 backdrop-blur-xl lg:hidden ${theme.panelBg} ${theme.panelBorder}`}
        >
          <div className="min-w-0">
            <p className="truncate text-sm font-extrabold">{venueName || "SongSangai"}</p>
            <p className={`truncate text-xs ${theme.textSecondary}`}>
              {activeSlide?.title || `Room ${roomCode} · Scan to request songs`}
            </p>
          </div>
          {joinUrl && (
            <div className="flex shrink-0 items-center gap-2.5">
              <span className="font-mono text-sm font-black tracking-widest">{roomCode}</span>
              <div className="rounded-xl bg-white p-1.5">
                <QRCodeSVG value={joinUrl} size={48} level="M" />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Animated Custom Message Banner (Marquee, Shimmer Sweep, Ambient Glow, or Neon Ticker) */}
      {venueBannerText && (
        <div
          className={`relative shrink-0 overflow-hidden rounded-2xl border backdrop-blur-xl [@media(max-height:430px)]:hidden ${
            venueBannerStyle === "neon_ticker" ? "shadow-[0_0_28px_rgba(0,0,0,0.45)]" : ""
          }`}
          style={{
            borderColor:
              venueBannerStyle === "neon_ticker" ? theme.brandHex : `${theme.brandHex}45`,
            background:
              venueBannerStyle === "neon_ticker"
                ? `linear-gradient(90deg, ${theme.brandHex}35 0%, ${theme.brandHex}18 50%, ${theme.brandHex}35 100%)`
                : `linear-gradient(90deg, ${theme.brandHex}22 0%, ${theme.brandHex}10 50%, ${theme.brandHex}22 100%)`,
            boxShadow:
              venueBannerStyle === "neon_ticker" ? `0 0 24px ${theme.brandHex}45` : undefined,
          }}
        >
          {/* Shimmer Light Sweep Overlay */}
          {venueBannerStyle === "shimmer" && (
            <div className="animate-banner-shimmer pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/25 to-transparent" />
          )}

          {/* Ambient Breathing Glow Overlay */}
          {venueBannerStyle === "pulse" && (
            <div
              className="animate-banner-glow pointer-events-none absolute inset-0"
              style={{
                background: `radial-gradient(ellipse at center, ${theme.brandHex}35 0%, transparent 72%)`,
              }}
            />
          )}

          {venueBannerStyle === "marquee" || venueBannerStyle === "neon_ticker" ? (
            <div className="relative z-10 flex items-center py-2 sm:py-2.5">
              {venueBannerStyle === "neon_ticker" && (
                <span
                  className="ml-3 mr-2 inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-black uppercase tracking-widest text-white shadow-sm sm:text-xs"
                  style={{ backgroundColor: theme.brandHex }}
                >
                  <Sparkles className="h-3 w-3" /> Live
                </span>
              )}
              <div className="min-w-0 flex-1 overflow-hidden">
                <div className="animate-marquee items-center whitespace-nowrap text-sm font-extrabold tracking-wide sm:text-base lg:text-lg">
                  <span className="inline-flex items-center gap-8 pr-8">
                    <span>{venueBannerText}</span>
                    <span style={{ color: theme.brandHex }}>✦</span>
                    <span>{venueBannerText}</span>
                    <span style={{ color: theme.brandHex }}>✦</span>
                  </span>
                  <span className="inline-flex items-center gap-8 pr-8" aria-hidden="true">
                    <span>{venueBannerText}</span>
                    <span style={{ color: theme.brandHex }}>✦</span>
                    <span>{venueBannerText}</span>
                    <span style={{ color: theme.brandHex }}>✦</span>
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <div className="relative z-10 flex items-center justify-center gap-2.5 px-4 py-2 text-center sm:py-2.5">
              <Sparkles className="h-4 w-4 shrink-0" style={{ color: theme.brandHex }} />
              <p className="truncate text-sm font-extrabold tracking-wide sm:text-base lg:text-lg">
                {venueBannerText}
              </p>
              <Sparkles className="h-4 w-4 shrink-0" style={{ color: theme.brandHex }} />
            </div>
          )}
        </div>
      )}
      </div>

      {/* Between-Song 8-Second Full-Screen Promo Spotlight Interstitial */}
      {interstitialSlide && !cinemaMode && (
        <div
          onClick={() => setInterstitialSlideIdx(null)}
          className={`fixed inset-0 z-40 flex cursor-pointer flex-col items-center justify-center p-8 backdrop-blur-2xl transition-opacity duration-500 ${theme.pageBg}`}
        >
          <div
            className="pointer-events-none absolute inset-0 opacity-20"
            style={{
              background: `radial-gradient(circle at center, ${theme.brandHex} 0%, transparent 70%)`,
            }}
          />
          <div className="animate-fade-slide relative z-10 flex w-full max-w-4xl flex-col items-center text-center">
            {venueLogoUrl && (
              <img
                src={venueLogoUrl}
                alt={venueName || "Venue"}
                className="mb-4 h-16 w-16 rounded-2xl bg-white/10 object-contain p-2 shadow-xl ring-1 ring-white/15"
              />
            )}
            <p
              className="text-sm font-extrabold uppercase tracking-[0.28em]"
              style={{ color: theme.brandHex }}
            >
              {venueName || snapshot.room.name}
              {interstitialSlide.badge ? ` · ${interstitialSlide.badge}` : ""}
            </p>
            {interstitialSlide.imageUrl && (
              <img
                src={interstitialSlide.imageUrl}
                alt={interstitialSlide.title}
                className="my-6 max-h-[42dvh] rounded-3xl object-cover shadow-2xl ring-1 ring-white/15"
              />
            )}
            <h2 className="mt-2 text-4xl font-black tracking-tight sm:text-6xl">
              {interstitialSlide.title}
            </h2>
            {interstitialSlide.subtitle && (
              <p className={`mt-3 max-w-2xl text-lg sm:text-2xl ${theme.textSecondary}`}>
                {interstitialSlide.subtitle}
              </p>
            )}
            {nowPlaying && (
              <div
                className={`mt-8 inline-flex items-center gap-2 rounded-full border px-5 py-2 text-sm font-semibold ${theme.cardBg} ${theme.cardBorder}`}
              >
                <span style={{ color: theme.brandHex }}>Now Playing:</span>
                <span className="max-w-md truncate">{nowPlaying.title}</span>
              </div>
            )}
          </div>
        </div>
      )}

      <FloatingReactionsOverlay items={reactions} />
      {wrapped && <PartyWrappedModal wrapped={wrapped} />}
    </main>
  );
}
