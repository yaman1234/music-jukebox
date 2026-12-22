"use client";

import { useEffect, useRef, useState } from "react";
import { BatteryCharging, Headphones, Loader2, Play, Video, Volume2, VolumeX } from "lucide-react";
import type { SkipSegment } from "@vibequeue/shared";

const SERVER_URL = process.env.NEXT_PUBLIC_SERVER_URL ?? "http://localhost:4000";

interface AudioPlayerProps {
  mode: "host" | "synced_guest";
  videoId: string;
  trackTitle: string;
  trackArtist: string;
  trackThumbnail: string;
  durationSec?: number;
  isPlaying: boolean;
  offsetSec: number;
  startedAtServerMs: number;
  serverTimeOffsetMs: number;
  skipSegments: SkipSegment[];
  sponsorBlockEnabled: boolean;
  smoothFadeEnabled?: boolean;
  muted?: boolean;
  onEnded?: () => void;
  onSkip?: () => void;
  onPlayStateChange?: (playing: boolean, currentTimeSec: number) => void;
  onSponsorSkip?: (segment: SkipSegment) => void;
  onTimeUpdate?: (currentTimeSec: number) => void;
  onSwitchToVideo?: () => void;
  onFallbackToVideo?: (reason: string) => void;
}

export function AudioPlayer({
  mode,
  videoId,
  trackTitle,
  trackArtist,
  trackThumbnail,
  durationSec = 0,
  isPlaying,
  offsetSec,
  startedAtServerMs,
  serverTimeOffsetMs,
  skipSegments,
  sponsorBlockEnabled,
  smoothFadeEnabled = false,
  muted = false,
  onEnded,
  onSkip,
  onPlayStateChange,
  onSponsorSkip,
  onTimeUpdate,
  onSwitchToVideo,
  onFallbackToVideo,
}: AudioPlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const lastStartedAtRef = useRef(startedAtServerMs);
  const lastSkippedSegmentKeyRef = useRef<string | null>(null);
  const lastVideoIdRef = useRef<string | null>(null);
  const isFadingRef = useRef(false);
  const [needsTapToPlay, setNeedsTapToPlay] = useState(mode === "synced_guest");
  const [loading, setLoading] = useState(true);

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
    needsTapToPlay,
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
    needsTapToPlay,
  };

  const callbacksRef = useRef({
    onEnded,
    onSkip,
    onPlayStateChange,
    onSponsorSkip,
    onTimeUpdate,
    onFallbackToVideo,
  });
  callbacksRef.current = {
    onEnded,
    onSkip,
    onPlayStateChange,
    onSponsorSkip,
    onTimeUpdate,
    onFallbackToVideo,
  };

  const computeTargetSec = () => {
    const s = syncRef.current;
    if (!s.isPlaying) return Math.max(0, s.offsetSec);
    const approxServerNow = Date.now() + s.serverTimeOffsetMs;
    return Math.max(0, s.offsetSec + (approxServerNow - s.startedAtServerMs) / 1000);
  };

  const qs = new URLSearchParams();
  if (trackTitle) qs.set("title", trackTitle);
  if (trackArtist) qs.set("artist", trackArtist);
  if (durationSec > 0) qs.set("duration", String(Math.round(durationSec)));
  const streamUrl = `${SERVER_URL}/api/audio/${encodeURIComponent(videoId)}?${qs.toString()}`;

  // Load new track when videoId changes
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (lastVideoIdRef.current === videoId) return;
    lastVideoIdRef.current = videoId;
    lastSkippedSegmentKeyRef.current = null;
    setLoading(true);

    audio.src = streamUrl;
    audio.muted = syncRef.current.muted;
    audio.volume = 1;
    audio.load();

    const tryStart = async () => {
      if (!syncRef.current.isPlaying || syncRef.current.needsTapToPlay) return;
      try {
        await audio.play();
        setNeedsTapToPlay(false);
      } catch {
        setNeedsTapToPlay(true);
      }
    };

    void tryStart();
  }, [videoId, streamUrl]);

  // Sync mute state
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.muted = muted;
    }
  }, [muted]);

  // Sync play/pause & explicit seek commands from server
  useEffect(() => {
    const audio = audioRef.current;
    const serverTimestampChanged = lastStartedAtRef.current !== startedAtServerMs;
    lastStartedAtRef.current = startedAtServerMs;
    if (!audio) return;
    if (needsTapToPlay) return;

    const current = audio.currentTime || 0;
    if (mode === "host" && serverTimestampChanged && Math.abs(current - offsetSec) > 1.5) {
      if (Number.isFinite(offsetSec)) {
        audio.currentTime = Math.max(0, offsetSec);
      }
    }

    if (isPlaying) {
      if (mode === "synced_guest") {
        const target = computeTargetSec();
        if (Math.abs(current - target) > 1.5 && audio.readyState >= 1) {
          audio.currentTime = target;
        }
      }
      if (audio.paused) {
        audio.play().catch(() => {
          setNeedsTapToPlay(true);
        });
      }
    } else if (!audio.paused) {
      audio.pause();
    }
  }, [isPlaying, offsetSec, startedAtServerMs, mode, needsTapToPlay]);

  // 250ms high-frequency polling for synced karaoke lyrics, SponsorBlock, and smooth fade-in/out
  useEffect(() => {
    const timer = setInterval(() => {
      const audio = audioRef.current;
      if (!audio) return;
      const s = syncRef.current;
      if (s.needsTapToPlay) return;

      const t = audio.currentTime;
      if (typeof t === "number" && Number.isFinite(t)) {
        callbacksRef.current.onTimeUpdate?.(t);

        // SponsorBlock auto-trim
        if (!audio.paused && s.sponsorBlockEnabled && s.skipSegments.length > 0) {
          const totalDur = Number.isFinite(audio.duration) ? audio.duration : durationSec;
          for (const seg of s.skipSegments) {
            if (t >= seg.start && t < seg.end - 0.5) {
              const segKey = `${videoId}:${seg.start}-${seg.end}`;
              if (lastSkippedSegmentKeyRef.current === segKey) break;
              lastSkippedSegmentKeyRef.current = segKey;

              callbacksRef.current.onSponsorSkip?.(seg);
              if (totalDur > 0 && seg.end >= totalDur - 2 && s.mode === "host") {
                callbacksRef.current.onEnded?.();
              } else {
                audio.currentTime = seg.end;
              }
              break;
            }
          }
        }

        // Smooth 3-second fade-in / fade-out
        if (!audio.paused && s.smoothFadeEnabled) {
          const dur = Number.isFinite(audio.duration) ? audio.duration : durationSec;
          if (dur > 10) {
            const remaining = dur - t;
            const FADE_SEC = 3;
            if (t < FADE_SEC) {
              isFadingRef.current = true;
              audio.volume = Math.min(1, Math.max(0.15, 0.15 + 0.85 * (t / FADE_SEC)));
            } else if (remaining < FADE_SEC && remaining >= 0) {
              isFadingRef.current = true;
              audio.volume = Math.min(1, Math.max(0.05, remaining / FADE_SEC));
            } else if (isFadingRef.current) {
              isFadingRef.current = false;
              audio.volume = 1;
            }
          }
        }
      }
    }, 250);

    return () => clearInterval(timer);
  }, [videoId, durationSec]);

  // Restore full volume if smoothFadeEnabled is toggled off
  useEffect(() => {
    if (!smoothFadeEnabled && isFadingRef.current && audioRef.current) {
      isFadingRef.current = false;
      audioRef.current.volume = 1;
    }
  }, [smoothFadeEnabled]);

  // Synced-guest drift correction every 5s
  useEffect(() => {
    if (mode !== "synced_guest" || needsTapToPlay) return;

    const timer = setInterval(() => {
      const audio = audioRef.current;
      if (!audio || audio.paused || !syncRef.current.isPlaying) return;
      const target = computeTargetSec();
      if (Math.abs(audio.currentTime - target) > 1.5 && audio.readyState >= 1) {
        audio.currentTime = target;
      }
    }, 5000);

    return () => clearInterval(timer);
  }, [mode, needsTapToPlay]);

  // Media Session API: full lock-screen metadata & Play/Pause/Skip/Seek controls on phones
  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession;

    if (typeof MediaMetadata !== "undefined" && trackTitle) {
      ms.metadata = new MediaMetadata({
        title: trackTitle,
        artist: trackArtist || "VibeQueue",
        album: "VibeQueue",
        artwork: trackThumbnail
          ? [
              { src: trackThumbnail, sizes: "480x360", type: "image/jpeg" },
              { src: trackThumbnail, sizes: "512x512", type: "image/jpeg" },
            ]
          : [],
      });
    }

    ms.playbackState = isPlaying && !needsTapToPlay ? "playing" : "paused";

    const safeSetHandler = (
      action: MediaSessionAction,
      handler: MediaSessionActionHandler | null
    ) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        // Unsupported on this browser
      }
    };

    safeSetHandler("play", () => {
      const audio = audioRef.current;
      if (!audio) return;
      setNeedsTapToPlay(false);
      void audio.play();
      if (syncRef.current.mode === "host") {
        callbacksRef.current.onPlayStateChange?.(true, audio.currentTime || 0);
      }
    });

    safeSetHandler("pause", () => {
      const audio = audioRef.current;
      if (!audio) return;
      audio.pause();
      if (syncRef.current.mode === "host") {
        callbacksRef.current.onPlayStateChange?.(false, audio.currentTime || 0);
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
  }, [trackTitle, trackArtist, trackThumbnail, isPlaying, needsTapToPlay, mode]);

  function handleTapToStart() {
    const audio = audioRef.current;
    setNeedsTapToPlay(false);
    if (!audio) return;
    audio.muted = syncRef.current.muted;
    const target = computeTargetSec();
    if (target > 0 && audio.readyState >= 1) {
      audio.currentTime = target;
    }
    if (syncRef.current.isPlaying) {
      audio.play().catch(() => {
        setNeedsTapToPlay(true);
      });
    }
  }

  return (
    <div className="flex w-full flex-col gap-2">
      {/* Native HTML5 audio element — plays with screen off on iOS Safari & Android Chrome */}
      <audio
        ref={audioRef}
        playsInline
        preload="auto"
        onLoadedMetadata={() => {
          setLoading(false);
          const audio = audioRef.current;
          if (!audio) return;
          const target = computeTargetSec();
          if (target > 1 && (!Number.isFinite(audio.duration) || target < audio.duration - 1)) {
            audio.currentTime = target;
          }
          if (syncRef.current.isPlaying && !syncRef.current.needsTapToPlay && audio.paused) {
            audio.play().catch(() => setNeedsTapToPlay(true));
          }
        }}
        onCanPlay={() => setLoading(false)}
        onWaiting={() => setLoading(true)}
        onPlaying={() => {
          setLoading(false);
          setNeedsTapToPlay(false);
        }}
        onEnded={() => {
          if (syncRef.current.mode === "host") {
            callbacksRef.current.onEnded?.();
          }
        }}
        onError={() => {
          setLoading(false);
          callbacksRef.current.onFallbackToVideo?.(
            "Background audio stream unavailable for this track — switched to YouTube Video player."
          );
        }}
      />

      {/* Battery-Saver Album Art Card (zero video decoding) */}
      <div className="relative flex items-center gap-3.5 overflow-hidden rounded-xl border border-emerald-500/30 bg-zinc-950/90 p-3 sm:p-4">
        <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-zinc-900 sm:h-24 sm:w-24">
          <img
            src={trackThumbnail}
            alt={trackTitle}
            className="h-full w-full object-cover"
          />
          {loading && !needsTapToPlay && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/60">
              <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />
            </div>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-300 ring-1 ring-emerald-500/30">
              <BatteryCharging className="h-3 w-3" /> Background Audio
            </span>
            {muted ? (
              <span className="inline-flex items-center gap-1 text-[11px] text-rose-400">
                <VolumeX className="h-3 w-3" /> Muted
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-[11px] text-zinc-400">
                <Volume2 className="h-3 w-3 text-emerald-400" /> Screen-off ready
              </span>
            )}
          </div>
          <p className="mt-1.5 text-xs text-zinc-400">
            Playing audio-only stream to save battery. You can lock your phone screen and control
            playback from the lock screen.
          </p>
        </div>

        {needsTapToPlay && (
          <button
            type="button"
            onClick={handleTapToStart}
            className="absolute inset-0 flex items-center justify-center gap-2.5 bg-zinc-950/85 text-white backdrop-blur-xs transition hover:bg-zinc-950/75"
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-600 shadow-lg">
              <Play className="h-5 w-5 fill-white" />
            </span>
            <span className="text-sm font-semibold">Tap to Start Background Audio</span>
          </button>
        )}
      </div>

      {onSwitchToVideo && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-950/70 px-3 py-1.5 text-xs">
          <span className="flex items-center gap-1.5 text-emerald-300">
            <Headphones className="h-3.5 w-3.5" />
            <span>Audio-Only Mode (Low Battery)</span>
          </span>
          <button
            type="button"
            onClick={onSwitchToVideo}
            className="flex items-center gap-1 rounded-lg bg-zinc-800 px-2.5 py-1 text-[11px] font-medium text-zinc-200 transition hover:bg-zinc-700"
          >
            <Video className="h-3 w-3" /> Switch to Video
          </button>
        </div>
      )}
    </div>
  );
}
