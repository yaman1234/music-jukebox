"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { io, type Socket } from "socket.io-client";
import { QRCodeSVG } from "qrcode.react";
import { Crown, Music2, Users } from "lucide-react";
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

const SERVER_URL = process.env.NEXT_PUBLIC_SERVER_URL ?? "http://localhost:4000";

export default function TvDisplayPage() {
  const params = useParams<{ code: string }>();
  const roomCode = (params.code ?? "").toUpperCase();

  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null);
  const [serverTimeOffsetMs, setServerTimeOffsetMs] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [reactions, setReactions] = useState<FloatingReactionItem[]>([]);
  const [wrapped, setWrapped] = useState<WrappedSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [joinUrl, setJoinUrl] = useState("");

  useEffect(() => {
    if (typeof window !== "undefined") {
      setJoinUrl(`${window.location.origin}/room/${roomCode}`);
    }
  }, [roomCode]);

  useEffect(() => {
    if (!roomCode) return;

    const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io(SERVER_URL, {
      transports: ["websocket", "polling"],
    });

    const tvToken = localStorage.getItem(`vq_tv_token_${roomCode}`) ?? undefined;

    socket.on("connect", () => {
      socket.emit("room:join", { roomCode, nickname: "TV Display", guestToken: tvToken }, (res) => {
        if (!res.ok || !res.data) {
          setError(res.error ?? "Room not found");
          return;
        }
        localStorage.setItem(`vq_tv_token_${roomCode}`, res.data.guestToken);
        setServerTimeOffsetMs(res.data.snapshot.serverNowMs - Date.now());
        setSnapshot(res.data.snapshot);
        setError(null);
      });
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

    socket.on("room:ended", ({ wrapped: summary }) => {
      setWrapped(summary);
    });

    return () => {
      socket.disconnect();
    };
  }, [roomCode]);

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

    const timer = setInterval(() => setElapsedSec(compute()), 1000);
    return () => clearInterval(timer);
  }, [snapshot?.playback, serverTimeOffsetMs]);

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
    <main className="relative flex min-h-screen flex-col justify-between overflow-hidden bg-gradient-to-br from-zinc-950 via-violet-950/30 to-zinc-950 p-8 lg:p-12">
      {/* Subtle blurred album-art backdrop */}
      {nowPlaying && (
        <div
          className="pointer-events-none absolute inset-0 bg-cover bg-center opacity-15 blur-3xl transition-all duration-1000"
          style={{ backgroundImage: `url(${nowPlaying.thumbnailUrl})` }}
        />
      )}

      {/* Top Bar */}
      <header className="relative z-10 flex items-start justify-between gap-6">
        <div>
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-600/25 text-violet-300 ring-1 ring-violet-500/40">
              <Music2 className="h-5 w-5" />
            </span>
            <div>
              <p className="text-xs font-semibold uppercase tracking-widest text-violet-400">
                VibeQueue · Party Display
              </p>
              <h1 className="text-3xl font-bold tracking-tight lg:text-4xl">
                {snapshot.room.name}
              </h1>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <span className="flex items-center gap-2 rounded-full bg-zinc-900/80 px-4 py-1.5 text-sm font-medium text-zinc-200 ring-1 ring-zinc-800">
              <Users className="h-4 w-4 text-emerald-400" /> {onlineCount} in room
            </span>
            {topDj && (
              <span className="flex items-center gap-2 rounded-full bg-amber-500/15 px-4 py-1.5 text-sm font-medium text-amber-300 ring-1 ring-amber-500/30">
                <Crown className="h-4 w-4" /> Top DJ: {topDj.nickname} ({topDj.karmaScore} karma)
              </span>
            )}
          </div>
        </div>

        {/* Corner QR Code */}
        <div className="flex items-center gap-4 rounded-2xl border border-zinc-800/90 bg-zinc-900/85 p-4 backdrop-blur-md">
          {joinUrl && (
            <div className="rounded-xl bg-white p-2.5">
              <QRCodeSVG value={joinUrl} size={112} level="M" />
            </div>
          )}
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-violet-400">
              Scan to Add &amp; Vote
            </p>
            <p className="mt-1 font-mono text-2xl font-bold tracking-wider text-white">
              {roomCode}
            </p>
            <p className="mt-1 text-xs text-zinc-400">No app or login needed</p>
          </div>
        </div>
      </header>

      {/* Center: Now Playing */}
      <section className="relative z-10 my-8 flex flex-col items-center gap-8 lg:flex-row lg:items-center">
        {nowPlaying ? (
          <>
            <img
              src={nowPlaying.thumbnailUrl}
              alt={nowPlaying.title}
              className="aspect-video w-full max-w-xl rounded-3xl object-cover shadow-2xl ring-1 ring-white/10"
            />
            <div className="min-w-0 flex-1">
              <div className="mb-3 flex items-center gap-2.5">
                <span className="rounded-full bg-violet-600/25 px-3 py-1 text-xs font-semibold uppercase tracking-widest text-violet-300 ring-1 ring-violet-500/40">
                  Now Playing
                </span>
                <span className="text-sm text-zinc-400">
                  {snapshot.playback.isPlaying ? "Live" : "Paused"}
                </span>
              </div>
              <h2 className="line-clamp-2 text-3xl font-extrabold tracking-tight text-white lg:text-5xl">
                {nowPlaying.title}
              </h2>
              <p className="mt-3 text-xl text-zinc-300">{nowPlaying.channelName}</p>
              <p className="mt-2 text-sm text-zinc-400">
                Queued by <span className="font-semibold text-zinc-200">{nowPlaying.addedByNickname}</span>
              </p>

              {durationSec > 0 && (
                <div className="mt-6 max-w-xl">
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-zinc-800/90">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-violet-500 to-fuchsia-500 transition-all duration-500"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                  <div className="mt-2 flex justify-between font-mono text-sm text-zinc-400">
                    <span>{formatDuration(elapsedSec)}</span>
                    <span>{formatDuration(durationSec)}</span>
                  </div>
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="mx-auto py-16 text-center">
            <h2 className="text-4xl font-bold text-zinc-200">Waiting for the next track...</h2>
            <p className="mt-3 text-lg text-zinc-400">
              Scan the QR code in the corner to add songs and vote them up!
            </p>
          </div>
        )}
      </section>

      {/* Bottom: Top 3 Up Next Ticker */}
      <footer className="relative z-10">
        <p className="mb-3 text-xs font-semibold uppercase tracking-widest text-zinc-400">
          Up Next — Highest Votes Play Next
        </p>
        {upNextTop3.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/40 p-5 text-sm text-zinc-400">
            Queue is empty — scan the QR code to add the next song!
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-3">
            {upNextTop3.map((item, idx) => (
              <div
                key={item.id}
                className={`flex items-center gap-3.5 rounded-2xl border p-3.5 backdrop-blur-md ${
                  idx === 0
                    ? "border-violet-500/40 bg-violet-950/35"
                    : "border-zinc-800/90 bg-zinc-900/70"
                }`}
              >
                <span className="font-mono text-lg font-bold text-violet-400">#{idx + 2}</span>
                <img
                  src={item.thumbnailUrl}
                  alt={item.title}
                  className="h-14 w-24 shrink-0 rounded-xl object-cover"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-white">{item.title}</p>
                  <p className="truncate text-xs text-zinc-400">{item.addedByNickname}</p>
                </div>
                <div className="rounded-xl bg-zinc-950/80 px-3 py-1.5 text-center ring-1 ring-zinc-800">
                  <p className="font-mono text-base font-bold text-emerald-400">{item.netVotes}</p>
                  <p className="text-[10px] uppercase text-zinc-500">votes</p>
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
