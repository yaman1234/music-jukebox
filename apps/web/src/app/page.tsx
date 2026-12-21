"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Music2, Radio, Users } from "lucide-react";

const SERVER_URL = process.env.NEXT_PUBLIC_SERVER_URL ?? "http://localhost:4000";

export default function HomePage() {
  const router = useRouter();
  const [roomName, setRoomName] = useState("");
  const [hostNickname, setHostNickname] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [guestNickname, setGuestNickname] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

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
        }),
      });
      if (!res.ok) throw new Error("Failed to create room");
      const data = (await res.json()) as {
        room: { code: string };
        host: { nickname: string };
        hostToken: string;
      };
      localStorage.setItem(`vq_token_${data.room.code}`, data.hostToken);
      localStorage.setItem(`vq_nick_${data.room.code}`, data.host.nickname);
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

  return (
    <main className="mx-auto flex min-h-screen max-w-4xl flex-col items-center justify-center px-4 py-12">
      <div className="mb-10 text-center">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-violet-600/20 text-violet-400 ring-1 ring-violet-500/40">
          <Music2 className="h-7 w-7" />
        </div>
        <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">VibeQueue</h1>
        <p className="mt-3 text-zinc-400">
          Host a YouTube playlist, let everyone add songs, and vote on what plays next.
        </p>
      </div>

      {error && (
        <div className="mb-6 w-full max-w-2xl rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      <div className="grid w-full max-w-2xl gap-6 md:grid-cols-2">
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
          <button
            type="submit"
            className="mt-auto rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-500"
          >
            Join Room
          </button>
        </form>
      </div>
    </main>
  );
}
