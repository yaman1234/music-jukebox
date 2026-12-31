"use client";

import { useEffect, useRef, useState } from "react";
import { Headphones, Sun, Video, Volume2 } from "lucide-react";
import type { SkipSegment } from "@vibequeue/shared";

interface YTPlayer {
  loadVideoById: (videoId: string, startSeconds?: number) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  mute: () => void;
  unMute: () => void;
  setVolume?: (volume: number) => void;
  getVolume?: () => number;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  destroy: () => void;
}

interface YTPlayerEvent {
  target: YTPlayer;
  data: number;
}

interface YTNamespace {
  Player: new (
    element: HTMLElement,
    options: {
      videoId: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (event: { target: YTPlayer }) => void;
        onStateChange?: (event: YTPlayerEvent) => void;
        onError?: (event: YTPlayerEvent) => void;
      };
    }
  ) => YTPlayer;
  PlayerState: {
    UNSTARTED: number;
    ENDED: number;
    PLAYING: number;
    PAUSED: number;
    BUFFERING: number;
    CUED: number;
  };
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytApiPromise: Promise<YTNamespace> | null = null;

function loadYouTubeIframeApi(): Promise<YTNamespace> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Window not available"));
  }
  if (window.YT?.Player) {
    return Promise.resolve(window.YT);
  }
  if (ytApiPromise) {
    return ytApiPromise;
  }

  ytApiPromise = new Promise<YTNamespace>((resolve) => {
    const prevCallback = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prevCallback?.();
      if (window.YT) resolve(window.YT);
    };

    const existing = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
    if (!existing) {
      const script = document.createElement("script");
      script.src = "https://www.youtube.com/iframe_api";
      script.async = true;
      document.head.appendChild(script);
    }
  });

  return ytApiPromise;
}

interface YouTubePlayerProps {
  mode: "host" | "synced_guest";
  videoId: string;
  trackTitle?: string;
  trackArtist?: string;
  trackThumbnail?: string;
  isPlaying: boolean;
  offsetSec: number;
  startedAtServerMs: number;
  serverTimeOffsetMs: number;
  skipSegments: SkipSegment[];
  sponsorBlockEnabled: boolean;
  smoothFadeEnabled?: boolean;
  muted?: boolean;
  initialUnlocked?: boolean;
  hideMobileControls?: boolean;
  cinemaMode?: boolean;
  fullWidth?: boolean;
  onEnded?: () => void;
  onSkip?: () => void;
  onError?: (code: number) => void;
  onPlayStateChange?: (playing: boolean, currentTimeSec: number) => void;
  /** Host only: the real player position, sent when the server's clock has drifted from it */
  onPositionReport?: (currentTimeSec: number) => void;
  onSponsorSkip?: (segment: SkipSegment) => void;
  onTimeUpdate?: (currentTimeSec: number) => void;
}

export function YouTubePlayer({
  mode,
  videoId,
  trackTitle,
  trackArtist,
  trackThumbnail,
  isPlaying,
  offsetSec,
  startedAtServerMs,
  serverTimeOffsetMs,
  skipSegments,
  sponsorBlockEnabled,
  smoothFadeEnabled = false,
  muted = false,
  initialUnlocked = false,
  hideMobileControls = false,
  cinemaMode = false,
  fullWidth = false,
  onEnded,
  onSkip,
  onError,
  onPlayStateChange,
  onPositionReport,
  onSponsorSkip,
  onTimeUpdate,
}: YouTubePlayerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayer | null>(null);
  const readyRef = useRef(false);
  const currentVideoIdRef = useRef(videoId);
  const lastRemoteIsPlayingRef = useRef(isPlaying);
  const lastStartedAtRef = useRef(startedAtServerMs);
  const lastSkippedSegmentKeyRef = useRef<string | null>(null);
  const baseVolumeRef = useRef(100);
  const isFadingRef = useRef(false);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);
  const [guestUnlocked, setGuestUnlocked] = useState(mode === "host" || initialUnlocked);
  const [audioOnly, setAudioOnly] = useState(false);
  const [keepAwake, setKeepAwake] = useState(false);
  const [wakeLockSupported, setWakeLockSupported] = useState(false);

  const syncRef = useRef({
    mode,
    isPlaying,
    offsetSec,
    startedAtServerMs,
    serverTimeOffsetMs,
    skipSegments,
    sponsorBlockEnabled,
    smoothFadeEnabled,
    muted,
    guestUnlocked,
  });
  syncRef.current = {
    mode,
    isPlaying,
    offsetSec,
    startedAtServerMs,
    serverTimeOffsetMs,
    skipSegments,
    sponsorBlockEnabled,
    smoothFadeEnabled,
    muted,
    guestUnlocked,
  };

  const callbacksRef = useRef({
    onEnded,
    onSkip,
    onError,
    onPlayStateChange,
    onPositionReport,
    onSponsorSkip,
    onTimeUpdate,
  });
  callbacksRef.current = {
    onEnded,
    onSkip,
    onError,
    onPlayStateChange,
    onPositionReport,
    onSponsorSkip,
    onTimeUpdate,
  };

  const isUnloadingRef = useRef(false);

  const computeTargetSec = () => {
    const s = syncRef.current;
    if (!s.isPlaying) return Math.max(0, s.offsetSec);
    const approxServerNow = Date.now() + s.serverTimeOffsetMs;
    return Math.max(0, s.offsetSec + (approxServerNow - s.startedAtServerMs) / 1000);
  };

  // The room clock can run past the end of the video. YouTube answers a seek beyond the end by
  // restarting from 0:00, so such a target must never be seeked to.
  const isPastEnd = (targetSec: number) => {
    const durationSec = playerRef.current?.getDuration?.() ?? 0;
    return durationSec > 0 && targetSec >= durationSec - 0.5;
  };

  const seekToTarget = (targetSec: number) => {
    if (!isPastEnd(targetSec)) playerRef.current?.seekTo(targetSec, true);
  };

  // Host: positions this player sent and whose server echo is still on its way
  const pendingReportsRef = useRef<Array<{ sec: number; sentAtMs: number }>>([]);
  // Host: drift that is only network delay, measured when our own report comes back
  const baselineDriftRef = useRef(0);

  const reportPlayState = (playing: boolean, currentTimeSec: number) => {
    pendingReportsRef.current = [
      ...pendingReportsRef.current.slice(-4),
      { sec: currentTimeSec, sentAtMs: Date.now() },
    ];
    callbacksRef.current.onPlayStateChange?.(playing, currentTimeSec);
  };

  const reportPositionIfDrifted = () => {
    if (!readyRef.current || !playerRef.current) return;
    if (syncRef.current.mode !== "host" || !syncRef.current.isPlaying) return;
    // One report at a time, but never get stuck if an echo was lost
    if (pendingReportsRef.current.some((r) => Date.now() - r.sentAtMs < 10_000)) return;
    const current = playerRef.current.getCurrentTime?.() ?? 0;
    const drift = current - computeTargetSec();
    if (Math.abs(drift - baselineDriftRef.current) <= 2) return;
    pendingReportsRef.current = [{ sec: current, sentAtMs: Date.now() }];
    callbacksRef.current.onPositionReport?.(current);
  };

  useEffect(() => {
    let cancelled = false;

    loadYouTubeIframeApi()
      .then((YT) => {
        if (cancelled || !containerRef.current) return;

        const mountNode = document.createElement("div");
        containerRef.current.innerHTML = "";
        containerRef.current.appendChild(mountNode);

        const initialStart = Math.floor(computeTargetSec());
        const isGuest = syncRef.current.mode === "synced_guest";

        const player = new YT.Player(mountNode, {
          videoId: currentVideoIdRef.current,
          playerVars: {
            autoplay: !isGuest && syncRef.current.isPlaying ? 1 : 0,
            start: initialStart,
            rel: 0,
            modestbranding: 1,
            playsinline: 1,
            controls: isGuest ? 0 : 1,
            iv_load_policy: 3,
            disablekb: isGuest ? 1 : 0,
            fs: isGuest ? 0 : 1,
          },
          events: {
            onReady: () => {
              readyRef.current = true;
              const s = syncRef.current;
              if (s.mode === "host") {
                const target = computeTargetSec();
                if (target > 1) {
                  seekToTarget(target);
                }
                if (s.muted) player.mute();
                else player.unMute();
                if (s.isPlaying) player.playVideo();
                else player.pauseVideo();
              } else if (s.guestUnlocked) {
                seekToTarget(computeTargetSec());
                if (s.muted) player.mute();
                else player.unMute();
                if (s.isPlaying) player.playVideo();
                else player.pauseVideo();
              } else {
                player.mute();
                player.pauseVideo();
              }
            },
            onStateChange: (event) => {
              if (syncRef.current.mode !== "host") return;
              const state = event.data;
              if (state === YT.PlayerState.ENDED) {
                callbacksRef.current.onEnded?.();
              } else if (state === YT.PlayerState.PLAYING) {
                if (!lastRemoteIsPlayingRef.current) {
                  lastRemoteIsPlayingRef.current = true;
                  reportPlayState(true, event.target.getCurrentTime());
                }
              } else if (state === YT.PlayerState.PAUSED) {
                // Ignore browser-induced pauses when tab is hidden, unloading, or unmounting
                // so switching tabs or leaving the room never pauses the room/TV radio stream
                if (
                  isUnloadingRef.current ||
                  (typeof document !== "undefined" && document.visibilityState !== "visible")
                ) {
                  return;
                }
                if (lastRemoteIsPlayingRef.current) {
                  lastRemoteIsPlayingRef.current = false;
                  reportPlayState(false, event.target.getCurrentTime());
                }
              }
            },
            onError: (event) => {
              if (syncRef.current.mode === "host") {
                callbacksRef.current.onError?.(event.data);
              }
            },
          },
        });

        playerRef.current = player;
      })
      .catch(() => {
        // Ignore SSR or script load errors
      });

    const markUnloading = () => {
      isUnloadingRef.current = true;
    };
    window.addEventListener("pagehide", markUnloading);
    window.addEventListener("beforeunload", markUnloading);

    return () => {
      cancelled = true;
      isUnloadingRef.current = true;
      window.removeEventListener("pagehide", markUnloading);
      window.removeEventListener("beforeunload", markUnloading);
      readyRef.current = false;
      playerRef.current?.destroy();
      playerRef.current = null;
    };
  }, []);

  // Load a new video when videoId changes
  useEffect(() => {
    if (currentVideoIdRef.current === videoId) return;
    currentVideoIdRef.current = videoId;
    lastSkippedSegmentKeyRef.current = null;
    pendingReportsRef.current = [];
    baselineDriftRef.current = 0;
    if (readyRef.current && playerRef.current) {
      const startSec = mode === "synced_guest" ? computeTargetSec() : 0;
      playerRef.current.loadVideoById(videoId, startSec);
      if (!isPlaying || (mode === "synced_guest" && !guestUnlocked)) {
        playerRef.current.pauseVideo();
      }
    }
  }, [videoId, isPlaying, mode, guestUnlocked]);

  // Sync play/pause & explicit seek commands from server
  useEffect(() => {
    lastRemoteIsPlayingRef.current = isPlaying;
    const serverTimestampChanged = lastStartedAtRef.current !== startedAtServerMs;
    lastStartedAtRef.current = startedAtServerMs;

    if (!readyRef.current || !playerRef.current) return;
    if (mode === "synced_guest" && !guestUnlocked) return;

    const current = playerRef.current.getCurrentTime?.() ?? 0;
    if (mode === "host" && serverTimestampChanged) {
      const echoIdx = pendingReportsRef.current.findIndex((r) => Math.abs(r.sec - offsetSec) < 0.01);
      if (echoIdx !== -1) {
        // Our own report coming back: this player already moved on while it was in transit
        pendingReportsRef.current = pendingReportsRef.current.slice(echoIdx + 1);
        baselineDriftRef.current = isPlaying ? current - computeTargetSec() : 0;
      } else {
        pendingReportsRef.current = [];
        baselineDriftRef.current = 0;
        if (Math.abs(current - offsetSec) > 1.5) seekToTarget(offsetSec);
      }
    }

    const state = playerRef.current.getPlayerState?.();
    if (isPlaying) {
      if (mode === "synced_guest") {
        const target = computeTargetSec();
        if (Math.abs(current - target) > 1.5) seekToTarget(target);
        // Already finished here: wait for the next track instead of replaying this one
        if (state === 0 && isPastEnd(target)) return;
      }
      if (state !== 1) playerRef.current.playVideo();
    } else if (state === 1) {
      playerRef.current.pauseVideo();
    }
  }, [isPlaying, offsetSec, startedAtServerMs, mode, guestUnlocked]);

  // SponsorBlock auto-trim polling (500ms)
  useEffect(() => {
    if (!sponsorBlockEnabled || skipSegments.length === 0) return;

    const timer = setInterval(() => {
      if (!readyRef.current || !playerRef.current) return;
      const s = syncRef.current;
      if (!s.isPlaying || (s.mode === "synced_guest" && !s.guestUnlocked)) return;
      if (playerRef.current.getPlayerState?.() !== 1) return;

      const nowSec = playerRef.current.getCurrentTime?.() ?? 0;
      const totalDur = playerRef.current.getDuration?.() ?? 0;

      for (const seg of s.skipSegments) {
        if (nowSec >= seg.start && nowSec < seg.end - 0.5) {
          const segKey = `${currentVideoIdRef.current}:${seg.start}-${seg.end}`;
          if (lastSkippedSegmentKeyRef.current === segKey) break;
          lastSkippedSegmentKeyRef.current = segKey;

          callbacksRef.current.onSponsorSkip?.(seg);
          if (totalDur > 0 && seg.end >= totalDur - 2 && s.mode === "host") {
            callbacksRef.current.onEnded?.();
          } else {
            playerRef.current.seekTo(seg.end, true);
          }
          break;
        }
      }
    }, 500);

    return () => clearInterval(timer);
  }, [sponsorBlockEnabled, skipSegments]);

  // High-frequency time update (250ms) for accurate synced karaoke lyrics & smooth fade-in/fade-out
  useEffect(() => {
    const timer = setInterval(() => {
      if (!readyRef.current || !playerRef.current) return;
      const s = syncRef.current;
      if (s.mode === "synced_guest" && !s.guestUnlocked) return;
      const state = playerRef.current.getPlayerState?.();
      if (state === 1 || state === 2) {
        const t = playerRef.current.getCurrentTime?.();
        if (typeof t === "number" && Number.isFinite(t)) {
          callbacksRef.current.onTimeUpdate?.(t);

          if (state === 1 && s.smoothFadeEnabled && playerRef.current.setVolume) {
            const dur = playerRef.current.getDuration?.() ?? 0;
            if (dur > 10) {
              const remaining = dur - t;
              const FADE_SEC = 3;
              if (t < FADE_SEC) {
                isFadingRef.current = true;
                const factor = 0.15 + 0.85 * Math.max(0, t / FADE_SEC);
                playerRef.current.setVolume(Math.round(baseVolumeRef.current * factor));
              } else if (remaining < FADE_SEC && remaining >= 0) {
                isFadingRef.current = true;
                const factor = Math.max(0.05, remaining / FADE_SEC);
                playerRef.current.setVolume(Math.round(baseVolumeRef.current * factor));
              } else if (isFadingRef.current) {
                isFadingRef.current = false;
                playerRef.current.setVolume(baseVolumeRef.current);
              } else {
                const currentVol = playerRef.current.getVolume?.();
                if (typeof currentVol === "number" && currentVol > 0) {
                  baseVolumeRef.current = currentVol;
                }
              }
            }
          }
        }
      }
    }, 250);

    return () => clearInterval(timer);
  }, []);

  // Sync mute state from parent button
  useEffect(() => {
    if (!readyRef.current || !playerRef.current) return;
    if (mode === "synced_guest" && !guestUnlocked) return;
    if (muted) {
      playerRef.current.mute();
    } else {
      playerRef.current.unMute();
    }
  }, [muted, mode, guestUnlocked]);

  // Restore base volume immediately if smoothFadeEnabled is turned off
  useEffect(() => {
    if (!smoothFadeEnabled && isFadingRef.current && readyRef.current && playerRef.current?.setVolume) {
      isFadingRef.current = false;
      playerRef.current.setVolume(baseVolumeRef.current);
    }
  }, [smoothFadeEnabled]);

  // Detect Screen Wake Lock support (keeps mobile playback alive without auto-locking)
  useEffect(() => {
    if (typeof navigator !== "undefined" && "wakeLock" in navigator) {
      setWakeLockSupported(true);
    }
  }, []);

  // Acquire / release Screen Wake Lock when Keep Awake is enabled
  useEffect(() => {
    if (!wakeLockSupported) return;
    let active = true;

    const acquire = async () => {
      if (!active || !keepAwake) return;
      try {
        const nav = navigator as Navigator & {
          wakeLock?: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> };
        };
        if (nav.wakeLock) {
          wakeLockRef.current = await nav.wakeLock.request("screen");
        }
      } catch {
        // Ignore if battery saver or browser blocks wake lock
      }
    };

    const release = async () => {
      try {
        await wakeLockRef.current?.release();
      } catch {
        // Ignore release errors
      }
      wakeLockRef.current = null;
    };

    if (keepAwake) {
      void acquire();
    } else {
      void release();
    }

    const onVisibility = () => {
      if (!document.hidden && keepAwake) {
        void acquire();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      active = false;
      document.removeEventListener("visibilitychange", onVisibility);
      void release();
    };
  }, [keepAwake, wakeLockSupported]);

  // Background / visibility playback resilience: attempt to resume when backgrounded or returning to tab
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (!readyRef.current || !playerRef.current) return;
      const s = syncRef.current;
      if (!s.isPlaying || (s.mode === "synced_guest" && !s.guestUnlocked)) return;

      if (document.hidden) {
        // Attempt to keep YouTube playback running in background-capable mobile browsers
        setTimeout(() => {
          if (readyRef.current && playerRef.current && syncRef.current.isPlaying) {
            if (playerRef.current.getPlayerState?.() !== 1) {
              playerRef.current.playVideo();
            }
          }
        }, 300);
      } else {
        // Returning from another tab / lock screen:
        // - For Host: the Host's player IS the source of truth, so NEVER seek backward/jump;
        //   only resume if the browser paused it while playback should be active.
        // - For Synced Guests: resync to the Host's live position only if drift is noticeable.
        if (s.mode === "synced_guest") {
          const target = computeTargetSec();
          const current = playerRef.current.getCurrentTime?.() ?? 0;
          if (Math.abs(current - target) > 2.5) seekToTarget(target);
          if (playerRef.current.getPlayerState?.() === 0 && isPastEnd(target)) return;
        }
        if (playerRef.current.getPlayerState?.() !== 1) {
          playerRef.current.playVideo();
        }
        // The browser may have stopped the music while hidden; tell the room where we really are
        reportPositionIfDrifted();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => document.removeEventListener("visibilitychange", handleVisibilityChange);
  }, []);

  // Media Session API: lock-screen & notification shade metadata + playback controls on phones
  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession;

    if (typeof MediaMetadata !== "undefined" && trackTitle) {
      ms.metadata = new MediaMetadata({
        title: trackTitle,
        artist: trackArtist ?? "SongSangai",
        album: "SongSangai",
        artwork: trackThumbnail
          ? [
              { src: trackThumbnail, sizes: "480x360", type: "image/jpeg" },
              { src: trackThumbnail, sizes: "512x512", type: "image/jpeg" },
            ]
          : [],
      });
    }

    ms.playbackState = isPlaying ? "playing" : "paused";

    const safeSetHandler = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        // Action not supported on this browser
      }
    };

    safeSetHandler("play", () => {
      if (!readyRef.current || !playerRef.current) return;
      playerRef.current.playVideo();
      if (syncRef.current.mode === "host") {
        reportPlayState(true, playerRef.current.getCurrentTime?.() ?? 0);
      }
    });

    safeSetHandler("pause", () => {
      if (!readyRef.current || !playerRef.current) return;
      playerRef.current.pauseVideo();
      if (syncRef.current.mode === "host") {
        reportPlayState(false, playerRef.current.getCurrentTime?.() ?? 0);
      }
    });

    safeSetHandler(
      "nexttrack",
      mode === "host" && callbacksRef.current.onSkip
        ? () => callbacksRef.current.onSkip?.()
        : null
    );

    return () => {
      safeSetHandler("play", null);
      safeSetHandler("pause", null);
      safeSetHandler("nexttrack", null);
    };
  }, [trackTitle, trackArtist, trackThumbnail, isPlaying, mode]);

  // Drift correction heartbeat every 5 seconds in Synced "Listen Together" mode
  useEffect(() => {
    if (mode !== "synced_guest" || !guestUnlocked) return;

    const timer = setInterval(() => {
      if (!readyRef.current || !playerRef.current || !syncRef.current.isPlaying) return;
      const target = computeTargetSec();
      const current = playerRef.current.getCurrentTime?.() ?? 0;
      if (Math.abs(current - target) > 1.5) seekToTarget(target);
    }, 5000);

    return () => clearInterval(timer);
  }, [mode, guestUnlocked]);

  // Host heartbeat: keep the room clock on the real player (buffering, ads, scrubbing, trims)
  useEffect(() => {
    if (mode !== "host") return;

    const timer = setInterval(() => {
      if (playerRef.current?.getPlayerState?.() === 1) reportPositionIfDrifted();
    }, 5000);

    return () => clearInterval(timer);
  }, [mode]);

  function handleGuestUnlock() {
    setGuestUnlocked(true);
    if (readyRef.current && playerRef.current) {
      if (syncRef.current.muted) {
        playerRef.current.mute();
      } else {
        playerRef.current.unMute();
      }
      seekToTarget(computeTargetSec());
      if (isPlaying) {
        playerRef.current.playVideo();
      }
    }
  }

  const isCollapsedAudio = mode === "synced_guest" && guestUnlocked && audioOnly;

  return (
    <div
      className={
        cinemaMode
          ? "flex h-full w-full flex-col"
          : `flex flex-col gap-1.5 ${fullWidth ? "w-full" : "sm:w-80"}`
      }
    >
      <div
        className={
          isCollapsedAudio
            ? "pointer-events-none h-px w-px overflow-hidden opacity-0"
            : cinemaMode
              ? "relative h-full w-full overflow-hidden bg-black"
              : "relative aspect-video w-full overflow-hidden rounded-xl bg-black lg:max-h-[48vh]"
        }
      >
        <div
          ref={containerRef}
          className={`h-full w-full [&>iframe]:h-full [&>iframe]:w-full ${
            hideMobileControls || (mode === "synced_guest" && guestUnlocked)
              ? "pointer-events-none"
              : ""
          }`}
        />
        {mode === "synced_guest" && !guestUnlocked && (
          <button
            type="button"
            onClick={handleGuestUnlock}
            className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-zinc-950/80 text-white backdrop-blur-sm transition hover:bg-zinc-950/70"
          >
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-violet-600 shadow-lg">
              <Volume2 className="h-6 w-6" />
            </span>
            <span className="text-sm font-semibold">Tap to Join &amp; Unmute</span>
            <span className="text-xs text-zinc-400">Synced Listen-Together Mode</span>
          </button>
        )}
      </div>

      {!cinemaMode &&
        !hideMobileControls &&
        (wakeLockSupported || (mode === "synced_guest" && guestUnlocked)) && (
        <div
          className={`${
            mode === "host" ? "flex sm:hidden" : "flex"
          } flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-950/80 px-3 py-1.5 text-xs`}
        >
          <span className="flex items-center gap-1.5 text-emerald-300">
            <Headphones className="h-3.5 w-3.5" />
            {mode === "synced_guest"
              ? audioOnly
                ? "Audio-Only Synced"
                : "Synced Audio Active"
              : "Mobile Playback Controls"}
          </span>
          <div className="flex items-center gap-1.5">
            {wakeLockSupported && (
              <button
                type="button"
                onClick={() => setKeepAwake((v) => !v)}
                className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                  keepAwake
                    ? "bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40"
                    : "bg-zinc-800 text-zinc-200 hover:bg-zinc-700"
                }`}
                title="Prevent your phone screen from sleeping while music plays"
              >
                <Sun className="h-3 w-3" /> {keepAwake ? "Screen Awake" : "Keep Awake"}
              </button>
            )}
            {mode === "synced_guest" && guestUnlocked && (
              <button
                type="button"
                onClick={() => setAudioOnly((v) => !v)}
                className="flex items-center gap-1 rounded-lg bg-zinc-800 px-2.5 py-1 text-[11px] font-medium text-zinc-200 transition hover:bg-zinc-700"
              >
                {audioOnly ? (
                  <>
                    <Video className="h-3 w-3" /> Show Video
                  </>
                ) : (
                  <>
                    <Headphones className="h-3 w-3" /> Audio-Only
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
