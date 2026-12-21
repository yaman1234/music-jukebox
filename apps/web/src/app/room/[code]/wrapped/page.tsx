"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import type { RoomStatus, WrappedSummary } from "@vibequeue/shared";
import { PartyWrappedModal } from "@/components/PartyWrappedModal";

const SERVER_URL = process.env.NEXT_PUBLIC_SERVER_URL ?? "http://localhost:4000";

interface WrappedApiResponse {
  wrapped: WrappedSummary;
  status: RoomStatus;
  createdAt: string;
  endedAt?: string;
  queuedCount: number;
}

export default function WrappedHistoryPage() {
  const params = useParams<{ code: string }>();
  const roomCode = (params.code ?? "").toUpperCase();

  const [data, setData] = useState<WrappedApiResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!roomCode) return;
    let cancelled = false;

    fetch(`${SERVER_URL}/api/rooms/${encodeURIComponent(roomCode)}/wrapped`)
      .then(async (res) => {
        if (!res.ok) {
          const body = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(body.error ?? "Room history not found");
        }
        return (await res.json()) as WrappedApiResponse;
      })
      .then((payload) => {
        if (!cancelled) {
          setData(payload);
          setError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Could not load party history");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [roomCode]);

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center p-6">
        <p className="text-sm text-zinc-400">Loading Party Wrapped for {roomCode}...</p>
      </main>
    );
  }

  if (error || !data) {
    return (
      <main className="flex min-h-screen items-center justify-center p-6">
        <div className="text-center">
          <p className="text-lg font-semibold text-zinc-200">{error ?? "History not found"}</p>
          <Link
            href="/"
            className="mt-4 inline-block rounded-xl bg-violet-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-violet-500"
          >
            Back to Home
          </Link>
        </div>
      </main>
    );
  }

  return <PartyWrappedModal wrapped={data.wrapped} roomStatus={data.status} standalone />;
}
