"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { io, type Socket } from "socket.io-client";
import { QRCodeSVG } from "qrcode.react";
import { Crown, KeyRound, MessageSquareHeart, Mic2, Music2, Users } from "lucide-react";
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
  const [showLyrics, setShowLyrics] = useState(false);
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
        setSnapshot((prev) => (prev ? { ...prev, playback, serverNowMs } : prev));
      });

      socket.on("room:participants", ({ participants }) => {
        setSnapshot((prev) => (prev ? { ...prev, participants } : prev));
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

    setElapsedSec(compute());
    if (!playback.isPlaying) return;

    const timer = setInterval(() => setElapsedSec(compute()), 250);
    return () => clearInterval(timer);
  }, [snapshot?.playback, serverTimeOffsetMs]);

  if (needsPasscode) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-zinc-950 p-8">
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
      <main className="flex min-h-screen items-center justify-center bg-zinc-950 p-8 text-center">
        <p className="text-2xl font-semibold text-zinc-300">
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

  return (
    <main className="fixed inset-0 flex h-dvh w-screen flex-col justify-between gap-3 overflow-hidden bg-gradient-to-br from-zinc-950 via-violet-950/30 to-zinc-950 p-4 lg:p-6">
      {/* Subtle blurred album-art backdrop */}
      {nowPlaying && (
        <div
          className="pointer-events-none absolute inset-0 bg-cover bg-center opacity-15 blur-3xl transition-all duration-1000"
          style={{ backgroundImage: `url(${nowPlaying.thumbnailUrl})` }}
        />
      )}

      {/* Top Bar */}
      <header className="relative z-10 flex shrink-0 items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-violet-600/25 text-violet-300 ring-1 ring-violet-500/40">
              <Music2 className="h-4 w-4" />
            </span>
            <h1 className="truncate text-xl font-bold tracking-tight lg:text-2xl">
              {snapshot.room.name}
            </h1>
            <span className="flex items-center gap-1.5 rounded-full bg-zinc-900/80 px-2.5 py-1 text-xs font-medium text-zinc-200 ring-1 ring-zinc-800">
              <Users className="h-3.5 w-3.5 text-emerald-400" /> {onlineCount}
            </span>
            {topDj && (
              <span className="flex items-center gap-1.5 rounded-full bg-amber-500/15 px-2.5 py-1 text-xs font-medium text-amber-300 ring-1 ring-amber-500/30">
                <Crown className="h-3.5 w-3.5" /> {topDj.nickname} ({topDj.karmaScore})
              </span>
            )}
            <button
              type="button"
              onClick={() => setShowLyrics((s) => !s)}
              disabled={!nowPlaying}
              className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ring-1 transition disabled:opacity-40 ${
                showLyrics
                  ? "bg-violet-600/30 text-violet-200 ring-violet-400/50"
                  : "bg-zinc-900/80 text-zinc-300 ring-zinc-800 hover:bg-zinc-800"
              }`}
            >
              <Mic2 className="h-3.5 w-3.5" /> {showLyrics ? "Hide Lyrics" : "Karaoke Lyrics"}
            </button>
          </div>
        </div>

        {/* Compact Corner QR Code */}
        <div className="flex shrink-0 items-center gap-2.5 rounded-xl border border-zinc-800/90 bg-zinc-900/85 px-3 py-2 backdrop-blur-md">
          {joinUrl && (
            <div className="rounded-lg bg-white p-1">
              <QRCodeSVG value={joinUrl} size={60} level="M" />
            </div>
          )}
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-widest text-violet-400">
              Scan to Join
            </p>
            <p className="font-mono text-lg font-bold tracking-wider text-white">{roomCode}</p>
            <p className="text-[10px] text-zinc-400">No login needed</p>
          </div>
        </div>
      </header>

      {/* Floating Mystery Reveal Toast (does not shift layout) */}
      {mysteryBanner && (
        <div className="pointer-events-none absolute left-1/2 top-20 z-30 -translate-x-1/2 rounded-full border border-fuchsia-500/50 bg-zinc-950/90 px-5 py-2 text-center text-sm font-semibold text-fuchsia-200 shadow-2xl backdrop-blur-md">
          {mysteryBanner}
        </div>
      )}

      {/* Center Stage: Fits inside remaining viewport height without scrolling */}
      <section className="relative z-10 flex min-h-0 flex-1 items-center overflow-hidden">
        {nowPlaying ? (
          <div
            className={`grid h-full w-full items-center gap-5 ${
              showLyrics
                ? "grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]"
                : "grid-cols-1 md:grid-cols-[auto_minmax(0,1fr)]"
            }`}
          >
            <div
              className={`flex min-w-0 items-center gap-5 ${
                showLyrics ? "flex-col items-start gap-3" : "flex-row"
              }`}
            >
              <img
                src={nowPlaying.thumbnailUrl}
                alt={nowPlaying.title}
                className={`aspect-video rounded-2xl object-cover shadow-2xl ring-1 ring-white/10 ${
                  showLyrics
                    ? "max-h-[24vh] w-auto max-w-full"
                    : "max-h-[38vh] w-auto max-w-[42vw]"
                }`}
              />
              <div className="min-w-0 flex-1">
                <div className="mb-1.5 flex items-center gap-2">
                  <span className="rounded-full bg-violet-600/25 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-widest text-violet-300 ring-1 ring-violet-500/40">
                    Now Playing
                  </span>
                  <span className="text-xs text-zinc-400">
                    {snapshot.playback.isPlaying ? "Live" : "Paused"}
                  </span>
                </div>
                <h2
                  className={`line-clamp-2 font-extrabold tracking-tight text-white ${
                    showLyrics ? "text-xl lg:text-2xl" : "text-2xl lg:text-4xl"
                  }`}
                >
                  {nowPlaying.title}
                </h2>
                <p className="mt-1 truncate text-sm text-zinc-300 lg:text-base">
                  {nowPlaying.channelName}
                </p>
                <p className="mt-0.5 text-xs text-zinc-400">
                  {nowPlaying.isAutoDj ? (
                    <span className="font-semibold text-violet-300">🤖 Auto-DJ Filler</span>
                  ) : (
                    <>
                      Queued by{" "}
                      <span className="font-semibold text-zinc-200">
                        {nowPlaying.addedByNickname}
                      </span>
                    </>
                  )}
                </p>

                {nowPlaying.dedication && (
                  <p className="mt-2 inline-flex max-w-full items-center gap-1.5 rounded-full bg-pink-500/20 px-3 py-1 text-xs font-medium text-pink-200 ring-1 ring-pink-500/40">
                    <MessageSquareHeart className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">&ldquo;{nowPlaying.dedication}&rdquo;</span>
                  </p>
                )}

                {durationSec > 0 && (
                  <div className="mt-3 max-w-xl">
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800/90">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-violet-500 to-fuchsia-500 transition-all duration-300"
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                    <div className="mt-1 flex justify-between font-mono text-[11px] text-zinc-400">
                      <span>{formatDuration(elapsedSec)}</span>
                      <span>{formatDuration(durationSec)}</span>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {showLyrics && (
              <div className="min-h-0 w-full">
                <LyricsPanel
                  title={nowPlaying.title}
                  channelName={nowPlaying.channelName}
                  elapsedSec={elapsedSec}
                  variant="tv"
                />
              </div>
            )}
          </div>
        ) : (
          <div className="mx-auto text-center">
            <h2 className="text-2xl font-bold text-zinc-200 lg:text-4xl">
              Waiting for the next track...
            </h2>
            <p className="mt-2 text-sm text-zinc-400 lg:text-base">
              Scan the QR code in the corner to add songs and vote them up!
            </p>
          </div>
        )}
      </section>

      {/* Bottom: Compact Top 3 Up Next Ticker */}
      <footer className="relative z-10 shrink-0">
        <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-widest text-zinc-400">
          Up Next — Highest Votes Play Next
        </p>
        {upNextTop3.length === 0 ? (
          <div className="rounded-xl border border-dashed border-zinc-800 bg-zinc-900/40 px-4 py-2.5 text-xs text-zinc-400">
            Queue is empty — scan the QR code to add the next song!
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-2.5">
            {upNextTop3.map((item, idx) => (
              <div
                key={item.id}
                className={`flex items-center gap-2.5 rounded-xl border p-2 backdrop-blur-md ${
                  idx === 0
                    ? "border-violet-500/40 bg-violet-950/35"
                    : "border-zinc-800/90 bg-zinc-900/70"
                }`}
              >
                <span className="font-mono text-xs font-bold text-violet-400">#{idx + 2}</span>
                <img
                  src={item.thumbnailUrl}
                  alt={item.title}
                  className="h-10 w-16 shrink-0 rounded-lg object-cover"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-white lg:text-sm">
                    {item.title}
                  </p>
                  <p className="truncate text-[11px] text-zinc-400">{item.addedByNickname}</p>
                </div>
                <div className="rounded-lg bg-zinc-950/80 px-2 py-1 text-center ring-1 ring-zinc-800">
                  <p
                    className={`font-mono text-xs font-bold ${
                      item.netVotes > 0
                        ? "text-emerald-400"
                        : item.netVotes < 0
                          ? "text-rose-400"
                          : "text-zinc-400"
                    }`}
                  >
                    {item.netVotes > 0 ? `+${item.netVotes}` : item.netVotes}
                  </p>
                  <p className="text-[8px] uppercase text-zinc-500">votes</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </footer>

      <FloatingReactionsOverlay items={reactions} />
      {wrapped && <PartyWrappedModal wrapped={wrapped} />}
    </main>
  );
}
