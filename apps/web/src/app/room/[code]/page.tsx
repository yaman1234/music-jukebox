"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { io, type Socket } from "socket.io-client";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BarChart3,
  Bot,
  Building2,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Coins,
  Copy,
  Crown,
  ExternalLink,
  EyeOff,
  GripVertical,
  Headphones,
  Heart,
  History,
  KeyRound,
  ListPlus,
  Loader2,
  Lock,
  Maximize2,
  MessageCircle,
  MessageSquareHeart,
  Mic2,
  Minimize2,
  MoreHorizontal,
  Pause,
  Pin,
  Play,
  Power,
  QrCode,
  Radio,
  Repeat,
  RotateCcw,
  Scissors,
  Send,
  Settings,
  Shield,
  ShieldCheck,
  SkipForward,
  Smile,
  Trash2,
  Tv,
  Unlock,
  UserRound,
  Users,
  UserX,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  X,
  Zap,
} from "lucide-react";
import {
  AUTO_DJ_GENRES,
  AUTO_DJ_LANGUAGES,
  AUTO_DJ_MOOD_CHIPS,
  formatDuration,
  type ClientToServerEvents,
  type PlaybackMode,
  type RoomSettings,
  type RoomSnapshot,
  type ServerToClientEvents,
  type SkipSegment,
  type VenueAnalytics,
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
import { LyricsPanel } from "@/components/LyricsPanel";
import { CinemaLyricsOverlay } from "@/components/CinemaLyricsOverlay";
import { AccountModal } from "@/components/AccountModal";
import { AnalyticsModal } from "@/components/AnalyticsModal";
import { FavoriteButton, FavoritesPanel } from "@/components/Favorites";
import { VenueStudioModal } from "@/components/VenueStudioModal";
import { getAccountToken, useAccount } from "@/lib/account";
import { saveRecentRoom } from "@/lib/recentRooms";
import { createPlaybackClock, usePlaybackTime, type PlaybackClock } from "@/lib/playbackClock";
import { resolveVenueTheme } from "@/lib/venueTheme";

const SERVER_URL = process.env.NEXT_PUBLIC_SERVER_URL ?? "http://localhost:4000";

function TrackProgressBar({
  clock,
  durationSec,
  isModerator,
  hasLocalPlayer,
  onSeek,
}: {
  clock: PlaybackClock;
  durationSec: number;
  isModerator: boolean;
  hasLocalPlayer: boolean;
  onSeek: (targetSec: number) => void;
}) {
  const elapsedSec = usePlaybackTime(clock);
  if (durationSec <= 0) return null;
  const progressPct = Math.min(100, (elapsedSec / durationSec) * 100);

  return (
    <div className={`${hasLocalPlayer ? "hidden sm:block" : "block"} mt-2 sm:mt-2.5`}>
      <div
        onClick={(e) => {
          if (!isModerator || durationSec <= 0) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
          const targetSec = Math.floor(ratio * durationSec);
          clock.setTime(targetSec);
          onSeek(targetSec);
        }}
        className={`h-1.5 w-full overflow-hidden rounded-full bg-zinc-800 ${
          isModerator ? "cursor-pointer hover:bg-zinc-700" : ""
        }`}
        title={isModerator ? "Click to seek" : undefined}
      >
        <div
          className="h-full rounded-full bg-violet-500 transition-[width] duration-200"
          style={{ width: `${progressPct}%` }}
        />
      </div>
      <div className="mt-1 flex justify-between font-mono text-[10px] text-zinc-500">
        <span>{formatDuration(elapsedSec)}</span>
        <span>{formatDuration(durationSec)}</span>
      </div>
    </div>
  );
}

function parseTags(csv: string | undefined): string[] {
  return (csv ?? "")
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
}

function TagInput({
  label,
  tags,
  onChange,
  suggestions,
  placeholder,
  maxTags = 8,
}: {
  label: string;
  tags: string[];
  onChange: (next: string[]) => void;
  suggestions?: readonly string[];
  placeholder: string;
  maxTags?: number;
}) {
  const [draft, setDraft] = useState("");

  const addTag = (raw: string) => {
    const cleaned = raw.trim();
    if (!cleaned || tags.length >= maxTags) return;
    if (tags.some((t) => t.toLowerCase() === cleaned.toLowerCase())) {
      setDraft("");
      return;
    }
    onChange([...tags, cleaned]);
    setDraft("");
  };

  const removeTag = (tagToRemove: string) => {
    onChange(tags.filter((t) => t.toLowerCase() !== tagToRemove.toLowerCase()));
  };

  const toggleSuggestion = (s: string) => {
    if (tags.some((t) => t.toLowerCase() === s.toLowerCase())) {
      removeTag(s);
    } else if (tags.length < maxTags) {
      onChange([...tags, s]);
    }
  };

  return (
    <div className="flex flex-col gap-1 text-[11px] text-zinc-400">
      <span className="font-semibold text-zinc-300">{label}</span>

      {/* Selected Tags + Inline Tag Creator */}
      <div className="flex min-h-[34px] flex-wrap items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-950 px-2 py-1 focus-within:border-violet-500">
        {tags.map((tag) => (
          <span
            key={tag}
            className="inline-flex items-center gap-1 rounded-full bg-violet-600/25 px-2.5 py-0.5 text-[11px] font-semibold text-violet-200 ring-1 ring-violet-500/40"
          >
            <span>{tag}</span>
            <button
              type="button"
              onClick={() => removeTag(tag)}
              className="rounded-full p-0.5 text-violet-300 transition hover:bg-violet-500/30 hover:text-white"
              aria-label={`Remove ${tag}`}
            >
              <X className="h-2.5 w-2.5" />
            </button>
          </span>
        ))}
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === ",") {
              e.preventDefault();
              addTag(draft);
            } else if (e.key === "Backspace" && !draft && tags.length > 0) {
              onChange(tags.slice(0, -1));
            }
          }}
          onBlur={() => {
            if (draft.trim()) addTag(draft);
          }}
          placeholder={tags.length === 0 ? placeholder : "Add another..."}
          className="min-w-[110px] flex-1 bg-transparent py-0.5 text-xs text-zinc-100 outline-none placeholder:text-zinc-500"
        />
        {draft.trim() && (
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              addTag(draft);
            }}
            className="shrink-0 rounded-md bg-violet-600 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-violet-500"
          >
            + Add
          </button>
        )}
      </div>

      {/* Quick-Toggle Suggestion Chips */}
      {suggestions && suggestions.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {suggestions.map((item) => {
            const selected = tags.some((t) => t.toLowerCase() === item.toLowerCase());
            return (
              <button
                key={item}
                type="button"
                onClick={() => toggleSuggestion(item)}
                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold transition ${
                  selected
                    ? "bg-violet-600 text-white"
                    : "bg-zinc-950 text-zinc-400 ring-1 ring-zinc-800 hover:text-zinc-200"
                }`}
              >
                {selected ? `✓ ${item}` : `+ ${item}`}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function RoomPage() {
  const params = useParams<{ code: string }>();
  const roomCode = (params.code ?? "").toUpperCase();

  const socketRef = useRef<Socket<ServerToClientEvents, ClientToServerEvents> | null>(null);
  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null);
  const [serverTimeOffsetMs, setServerTimeOffsetMs] = useState(0);
  const [hostConnected, setHostConnected] = useState(true);
  const [needsNickname, setNeedsNickname] = useState(false);
  const [needsPasscode, setNeedsPasscode] = useState(false);
  const [nicknameInput, setNicknameInput] = useState("");
  const [passcodeInput, setPasscodeInput] = useState("");
  const [statusError, setStatusError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [voteToast, setVoteToast] = useState<{
    message: string;
    variant: "success" | "error";
  } | null>(null);
  const voteToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [adding, setAdding] = useState(false);
  const [triggeringAutoDj, setTriggeringAutoDj] = useState(false);
  const [requeuingHistory, setRequeuingHistory] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [showQrModal, setShowQrModal] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showMobileMenu, setShowMobileMenu] = useState(false);
  const [showMobileExtras, setShowMobileExtras] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [cinemaMode, setCinemaMode] = useState(false);
  const [cinemaSubtitles, setCinemaSubtitles] = useState(true);
  const [rightTab, setRightTab] = useState<
    "queue" | "lyrics" | "autodj" | "users" | "chat" | "history" | "favorites"
  >("queue");
  const rightTabRef = useRef(rightTab);
  rightTabRef.current = rightTab;
  const [unreadChat, setUnreadChat] = useState(0);
  const [chatInput, setChatInput] = useState("");
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const queueListRef = useRef<HTMLUListElement | null>(null);
  const queueScrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [queueScrollNav, setQueueScrollNav] = useState({
    visible: false,
    canUp: false,
    canDown: false,
  });
  const [draggedItemId, setDraggedItemId] = useState<string | null>(null);
  const [dragOverItemId, setDragOverItemId] = useState<string | null>(null);
  const playbackClockRef = useRef<PlaybackClock>(createPlaybackClock(0));
  const lastNowPlayingIdRef = useRef<string | null>(null);
  const queueScrollRafRef = useRef<number | null>(null);
  const [mySkipChoice, setMySkipChoice] = useState<"skip" | "keep" | null>(null);
  const [reactions, setReactions] = useState<FloatingReactionItem[]>([]);
  const [wrapped, setWrapped] = useState<WrappedSummary | null>(null);
  const [showStaffModal, setShowStaffModal] = useState(false);
  const [showVenueStudio, setShowVenueStudio] = useState(false);
  const [showAccount, setShowAccount] = useState(false);
  const [showAnalytics, setShowAnalytics] = useState(false);
  const account = useAccount();
  const [showEndRoomConfirm, setShowEndRoomConfirm] = useState(false);
  const [endingRoom, setEndingRoom] = useState(false);
  const [showWifiInfo, setShowWifiInfo] = useState(false);
  const [staffPinInput, setStaffPinInput] = useState("");
  const [staffAuthError, setStaffAuthError] = useState<string | null>(null);
  const [staffAuthLoading, setStaffAuthLoading] = useState(false);
  const [autoDjLangDraft, setAutoDjLangDraft] = useState("");
  const [autoDjGenreDraft, setAutoDjGenreDraft] = useState("");
  const [autoDjArtistsDraft, setAutoDjArtistsDraft] = useState("");
  const [autoDjPrefsSaved, setAutoDjPrefsSaved] = useState(false);

  const showTransientNotice = useCallback((message: string) => {
    setNotice(message);
    setTimeout(() => {
      setNotice((prev) => (prev === message ? null : prev));
    }, 5000);
  }, []);

  const connectAndJoin = useCallback(
    (nickname: string, existingToken?: string, passcode?: string) => {
      if (!roomCode) return;

      socketRef.current?.disconnect();

      const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io(SERVER_URL, {
        transports: ["websocket", "polling"],
      });
      socketRef.current = socket;

      socket.on("connect", () => {
        socket.emit(
          "room:join",
          {
            roomCode,
            nickname,
            // Read on every (re)connect: a first-time guest only gets a token after joining
            guestToken: localStorage.getItem(`vq_token_${roomCode}`) ?? existingToken,
            passcode,
            accountToken: getAccountToken() ?? undefined,
          },
          (res) => {
            if (!res.ok || !res.data) {
              if (res.error === "PASSCODE_REQUIRED" || res.error === "Invalid room passcode") {
                setNeedsPasscode(true);
                setNeedsNickname(false);
                setStatusError(res.error === "Invalid room passcode" ? res.error : null);
                return;
              }
              setStatusError(res.error ?? "Failed to join room");
              return;
            }
            localStorage.setItem(`vq_token_${roomCode}`, res.data.guestToken);
            localStorage.setItem(`vq_nick_${roomCode}`, res.data.snapshot.self.nickname);
            localStorage.setItem("vq_global_nick", res.data.snapshot.self.nickname);
            saveRecentRoom({
              code: roomCode,
              name: res.data.snapshot.room.name,
              role: res.data.snapshot.self.role === "ADMIN" ? "ADMIN" : "GUEST",
              isPersonal: Boolean(res.data.snapshot.room.settings.unlisted),
            });
            setServerTimeOffsetMs(res.data.snapshot.serverNowMs - Date.now());
            const anyHostOnline = res.data.snapshot.participants.some(
              (p) => p.role === "ADMIN" && p.isConnected
            );
            setHostConnected(anyHostOnline);
            lastNowPlayingIdRef.current = res.data.snapshot.playback.nowPlaying?.id ?? null;
            setSnapshot(res.data.snapshot);
            setNeedsNickname(false);
            setNeedsPasscode(false);
            setStatusError(null);
          }
        );
      });

      socket.on("queue:updated", ({ queue, history, pendingQueue }) => {
        setSnapshot((prev) =>
          prev
            ? {
                ...prev,
                queue,
                history: history ?? prev.history,
                pendingQueue: pendingQueue ?? prev.pendingQueue,
              }
            : prev
        );
      });

      socket.on("playback:updated", ({ playback, serverNowMs }) => {
        setServerTimeOffsetMs(serverNowMs - Date.now());
        const nextId = playback.nowPlaying?.id ?? null;
        if (lastNowPlayingIdRef.current !== nextId) {
          lastNowPlayingIdRef.current = nextId;
          setMySkipChoice(null);
          playbackClockRef.current.setTime(playback.offsetSec ?? 0);
        }
        setSnapshot((prev) => (prev ? { ...prev, playback, serverNowMs } : prev));
      });

      socket.on("room:participants", ({ participants }) => {
        setSnapshot((prev) => {
          if (!prev) return prev;
          const updatedSelf = participants.find((p) => p.id === prev.self.id) ?? prev.self;
          const currentHost =
            participants.find((p) => p.role === "ADMIN" && p.isConnected) ??
            participants.find((p) => p.role === "ADMIN");
          setHostConnected(Boolean(currentHost?.isConnected));
          return {
            ...prev,
            participants,
            self: updatedSelf,
            room: currentHost
              ? { ...prev.room, hostParticipantId: currentHost.id }
              : prev.room,
          };
        });
      });

      socket.on("room:host_status", ({ hostConnected: connected, transferredToNickname }) => {
        setHostConnected(connected);
        if (transferredToNickname) {
          showTransientNotice(`👑 ${transferredToNickname} is now the Host!`);
        }
      });

      socket.on("room:settings_updated", ({ playbackMode, votingMode, settings, hasStaffPin }) => {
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

      socket.on("chat:message", ({ message }) => {
        setSnapshot((prev) =>
          prev
            ? { ...prev, chatMessages: [...(prev.chatMessages ?? []), message].slice(-100) }
            : prev
        );
        if (rightTabRef.current !== "chat") {
          setUnreadChat((c) => c + 1);
        }
      });

      socket.on("room:mystery_reveal", ({ trackTitle, addedByNickname, bonusKarma }) => {
        showTransientNotice(
          `🎭 Mystery DJ Reveal: "${trackTitle}" was picked by ${addedByNickname} (+${bonusKarma} DJ Karma!)`
        );
      });

      socket.on("room:kicked", ({ reason }) => {
        setSnapshot(null);
        setStatusError(reason);
        socket.disconnect();
      });

      socket.on("room:ended", ({ wrapped: summary }) => {
        setWrapped(summary);
      });
    },
    [roomCode, showTransientNotice]
  );

  useEffect(() => {
    if (!roomCode) return;
    const savedToken = localStorage.getItem(`vq_token_${roomCode}`) ?? undefined;
    const savedNick =
      localStorage.getItem(`vq_nick_${roomCode}`) ?? localStorage.getItem("vq_global_nick");

    if (!savedToken && !savedNick) {
      setNeedsNickname(true);
      return;
    }

    connectAndJoin(savedNick ?? "Guest", savedToken);

    return () => {
      socketRef.current?.disconnect();
    };
  }, [roomCode, connectAndJoin]);

  // Signing in or out while in the room updates ownership without reconnecting the player
  const inRoom = Boolean(snapshot);
  const accountId = account?.id ?? null;
  useEffect(() => {
    if (!inRoom) return;
    socketRef.current?.emit(
      "room:attach_account",
      { roomCode, accountToken: getAccountToken() },
      (res) => {
        if (res.ok && res.data) setSnapshot((prev) => (prev ? { ...prev, ...res.data } : prev));
      }
    );
  }, [inRoom, accountId, roomCode]);

  const loadAnalytics = useCallback(
    (rangeDays: number) =>
      new Promise<VenueAnalytics>((resolve, reject) => {
        const socket = socketRef.current;
        if (!socket) {
          reject(new Error("Not connected to the room"));
          return;
        }
        const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
        socket.emit("room:analytics", { roomCode, rangeDays, timeZone }, (res) => {
          if (res.ok && res.data) resolve(res.data);
          else reject(new Error(res.error ?? "Could not load analytics"));
        });
      }),
    [roomCode]
  );
  const closeAnalytics = useCallback(() => setShowAnalytics(false), []);
  const closeAccount = useCallback(() => setShowAccount(false), []);

  // Live playback progress timer for Guests in HOST_ONLY mode (when no local YouTubePlayer is active).
  // When a local YouTubePlayer is mounted (Host or Synced Guest), onTimeUpdate is the single source of truth
  // so elapsedSec never fluctuates between server wall-clock and player time.
  const hasLocalPlayer = Boolean(
    snapshot && (snapshot.self.role === "ADMIN" || snapshot.room.playbackMode === "SYNCED")
  );

  useEffect(() => {
    const playback = snapshot?.playback;
    if (!playback?.nowPlaying) {
      playbackClockRef.current.setTime(0);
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

    if (!hasLocalPlayer) {
      playbackClockRef.current.setTime(computeElapsed());
    }
    if (!playback.isPlaying || hasLocalPlayer) return;

    const interval = setInterval(() => {
      playbackClockRef.current.setTime(computeElapsed());
    }, 250);

    return () => clearInterval(interval);
  }, [snapshot?.playback, serverTimeOffsetMs, hasLocalPlayer]);

  useEffect(() => {
    if (rightTab === "lyrics" && !snapshot?.playback.nowPlaying) {
      setRightTab("queue");
    }
    if (rightTab === "chat") {
      setUnreadChat(0);
    }
  }, [rightTab, snapshot?.playback.nowPlaying]);

  useEffect(() => {
    if (rightTab === "chat" && chatScrollRef.current) {
      chatScrollRef.current.scrollTo({
        top: chatScrollRef.current.scrollHeight,
        behavior: "smooth",
      });
    }
  }, [rightTab, snapshot?.chatMessages?.length]);

  useEffect(() => {
    if (!showSettings && !cinemaMode && !showStaffModal && !showVenueStudio && !showEndRoomConfirm) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowSettings(false);
        setCinemaMode(false);
        setShowStaffModal(false);
        setShowVenueStudio(false);
        setShowEndRoomConfirm(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showSettings, cinemaMode, showStaffModal, showVenueStudio, showEndRoomConfirm]);

  useEffect(() => {
    if (!snapshot) return;
    setAutoDjLangDraft(snapshot.room.settings.autoDjLanguage ?? "");
    setAutoDjGenreDraft(snapshot.room.settings.autoDjGenre ?? "");
    setAutoDjArtistsDraft(snapshot.room.settings.autoDjArtists ?? "");
  }, [
    snapshot?.room.settings.autoDjLanguage,
    snapshot?.room.settings.autoDjGenre,
    snapshot?.room.settings.autoDjArtists,
  ]);

  function handleJoinWithNickname(e: React.FormEvent) {
    e.preventDefault();
    const nick = nicknameInput.trim() || "Guest";
    localStorage.setItem(`vq_nick_${roomCode}`, nick);
    localStorage.setItem("vq_global_nick", nick);
    connectAndJoin(nick, undefined, passcodeInput.trim() || undefined);
  }

  function handleJoinWithPasscode(e: React.FormEvent) {
    e.preventDefault();
    const nick =
      localStorage.getItem(`vq_nick_${roomCode}`) ||
      localStorage.getItem("vq_global_nick") ||
      nicknameInput.trim() ||
      "Guest";
    connectAndJoin(nick, undefined, passcodeInput.trim());
  }

  function handleSetRole(
    targetParticipantId: string,
    action: "promote_cohost" | "demote_guest" | "transfer_host"
  ) {
    if (
      action === "transfer_host" &&
      !window.confirm("Transfer primary Host role to this participant? You will become a Co-Host.")
    ) {
      return;
    }
    socketRef.current?.emit("participant:set_role", { roomCode, targetParticipantId, action }, (res) => {
      if (!res.ok && res.error) setStatusError(res.error);
    });
  }

  function handleKickParticipant(targetParticipantId: string, targetNickname: string) {
    if (!window.confirm(`Kick and block ${targetNickname} from this room?`)) {
      return;
    }
    socketRef.current?.emit("participant:kick", { roomCode, targetParticipantId }, (res) => {
      if (!res.ok && res.error) {
        setStatusError(res.error);
      } else {
        showTransientNotice(`Removed ${targetNickname} from the room.`);
      }
    });
  }

  function handlePin(queueItemId: string) {
    socketRef.current?.emit("queue:pin", { roomCode, queueItemId }, (res) => {
      if (!res.ok && res.error) setStatusError(res.error);
    });
  }

  function handleQueueScroll() {
    if (queueScrollRafRef.current !== null) return;
    queueScrollRafRef.current = requestAnimationFrame(() => {
      queueScrollRafRef.current = null;
      const el = queueListRef.current;
      if (!el) return;
      const isScrollable = el.scrollHeight > el.clientHeight + 24;
      if (!isScrollable) {
        setQueueScrollNav((prev) =>
          prev.visible || prev.canUp || prev.canDown
            ? { visible: false, canUp: false, canDown: false }
            : prev
        );
        return;
      }
      const canUp = el.scrollTop > 24;
      const canDown = el.scrollTop + el.clientHeight < el.scrollHeight - 24;
      const visible = canUp || canDown;
      setQueueScrollNav((prev) =>
        prev.visible === visible && prev.canUp === canUp && prev.canDown === canDown
          ? prev
          : { visible, canUp, canDown }
      );

      if (queueScrollTimerRef.current) clearTimeout(queueScrollTimerRef.current);
      queueScrollTimerRef.current = setTimeout(() => {
        setQueueScrollNav((prev) => (prev.visible ? { ...prev, visible: false } : prev));
      }, 1600);
    });
  }

  function scrollQueueTo(position: "top" | "bottom") {
    const el = queueListRef.current;
    if (!el) return;
    el.scrollTo({
      top: position === "top" ? 0 : el.scrollHeight,
      behavior: "smooth",
    });
  }

  function handleSendChat(e: React.FormEvent) {
    e.preventDefault();
    const text = chatInput.trim();
    if (!text || !socketRef.current) return;
    socketRef.current.emit("chat:send", { roomCode, text }, (res) => {
      if (!res.ok && res.error) {
        setStatusError(res.error);
      } else {
        setChatInput("");
      }
    });
  }

  function handleDropReorder(targetItemId: string) {
    if (!isModerator || !snapshot || !draggedItemId || draggedItemId === targetItemId) {
      setDraggedItemId(null);
      setDragOverItemId(null);
      return;
    }
    const items = [...snapshot.queue];
    const fromIdx = items.findIndex((i) => i.id === draggedItemId);
    const toIdx = items.findIndex((i) => i.id === targetItemId);
    if (fromIdx === -1 || toIdx === -1) {
      setDraggedItemId(null);
      setDragOverItemId(null);
      return;
    }
    const [moved] = items.splice(fromIdx, 1);
    items.splice(toIdx, 0, moved);
    const orderedItemIds = items.map((i) => i.id);

    // Optimistic update
    setSnapshot((prev) => (prev ? { ...prev, queue: items } : prev));
    setDraggedItemId(null);
    setDragOverItemId(null);

    socketRef.current?.emit("queue:reorder", { roomCode, orderedItemIds }, (res) => {
      if (!res.ok && res.error) setStatusError(res.error);
    });
  }

  function handleAddSong(payload: {
    urlOrId: string;
    title?: string;
    channelName?: string;
    durationSec?: number;
    dedication?: string;
  }) {
    if (!socketRef.current) return;
    setAdding(true);
    setStatusError(null);
    socketRef.current.emit("queue:add", { roomCode, ...payload }, (res) => {
      setAdding(false);
      if (!res.ok) {
        const errMsg = res.error ?? "Could not add song";
        setStatusError(errMsg);
        showVoteToast(errMsg, "error");
      } else if (res.data?.pendingApproval) {
        showVoteToast("⏳ Song sent to Host for approval!", "success");
      } else {
        showVoteToast(
          payload.title ? `✓ Added "${payload.title}" to queue!` : "✓ Song added to queue!",
          "success"
        );
      }
    });
  }

  function handleApprovePending(queueItemId: string) {
    socketRef.current?.emit("queue:approve", { roomCode, queueItemId }, (res) => {
      if (!res.ok && res.error) {
        setStatusError(res.error);
      } else {
        showTransientNotice("✓ Song approved and added to queue!");
      }
    });
  }

  function handleRejectPending(queueItemId: string) {
    socketRef.current?.emit("queue:reject", { roomCode, queueItemId }, (res) => {
      if (!res.ok && res.error) setStatusError(res.error);
    });
  }

  function handleSetStaffPin(pin: string | null): Promise<{ ok: boolean; error?: string }> {
    return new Promise((resolve) => {
      if (!socketRef.current) {
        resolve({ ok: false, error: "Not connected" });
        return;
      }
      socketRef.current.emit("room:set_staff_pin", { roomCode, staffPin: pin ?? "" }, (res) => {
        resolve(res);
      });
    });
  }

  function handleStaffAuth(desiredRole: "ADMIN" | "CO_HOST") {
    if (!socketRef.current || staffAuthLoading) return;
    const trimmed = staffPinInput.trim();
    if (!trimmed) {
      setStaffAuthError("Please enter the Staff PIN.");
      return;
    }
    setStaffAuthLoading(true);
    setStaffAuthError(null);
    socketRef.current.emit("room:staff_auth", { roomCode, staffPin: trimmed, desiredRole }, (res) => {
      setStaffAuthLoading(false);
      if (!res.ok) {
        setStaffAuthError(res.error ?? "Invalid Staff PIN");
      } else {
        setShowStaffModal(false);
        setStaffPinInput("");
        setStaffAuthError(null);
        showTransientNotice(
          desiredRole === "ADMIN"
            ? "👑 Authenticated! You are now the Venue Host."
            : "🛡️ Authenticated! You are now a Venue Co-Host."
        );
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
        const errMsg = res.error ?? "Could not import playlist";
        setStatusError(errMsg);
        showVoteToast(errMsg, "error");
      } else if (res.data) {
        const skippedNote =
          res.data.skippedCount > 0 ? ` (${res.data.skippedCount} skipped)` : "";
        showVoteToast(
          `✓ Imported ${res.data.addedCount} songs from playlist${skippedNote}.`,
          "success"
        );
      }
    });
  }

  const showVoteToast = useCallback(
    (message: string, variant: "success" | "error" = "success") => {
      setVoteToast({ message, variant });
      if (voteToastTimerRef.current) clearTimeout(voteToastTimerRef.current);
      voteToastTimerRef.current = setTimeout(() => {
        setVoteToast(null);
      }, 2600);
    },
    []
  );

  function handleVote(queueItemId: string, delta: number) {
    setStatusError(null);
    const targetItem = snapshot?.queue.find((q) => q.id === queueItemId);
    const prevVote = targetItem ? (targetItem.votesByParticipant[snapshot!.self.id] ?? 0) : 0;
    const isTokenMode = snapshot?.room.votingMode === "TOKENS";

    socketRef.current?.emit("queue:vote", { roomCode, queueItemId, delta }, (res) => {
      if (!res.ok && res.error) {
        setStatusError(res.error);
      } else if (isTokenMode) {
        showVoteToast(delta >= 3 ? `⚡ Super-Boosted (+${delta})` : `⚡ Boosted (+${delta})`);
      } else if (delta === prevVote) {
        showVoteToast("Vote removed");
      } else if (delta > 0) {
        showVoteToast("👍 Vote added (+1)");
      } else {
        showVoteToast("👎 Downvoted (-1)");
      }
    });
  }

  function handleSkipVote(choice: "skip" | "keep") {
    setStatusError(null);
    socketRef.current?.emit("playback:skip_vote", { roomCode, choice }, (res) => {
      if (!res.ok && res.error) {
        setStatusError(res.error);
      } else {
        setMySkipChoice((prev) => (prev === choice ? null : choice));
      }
    });
  }

  function handleSendReaction(emoji: string) {
    socketRef.current?.emit("reaction:send", { roomCode, emoji });
  }

  function handlePlaybackControl(
    action: "play" | "pause" | "skip" | "seek" | "ended",
    offsetSec?: number,
    queueItemId?: string
  ) {
    socketRef.current?.emit("playback:control", { roomCode, action, offsetSec, queueItemId }, (res) => {
      if (!res.ok && res.error) setStatusError(res.error);
    });
  }

  function handlePlayerError() {
    showTransientNotice("Video unavailable or restricted — skipping to next track.");
    handlePlaybackControl("skip", undefined, snapshot?.playback.nowPlaying?.id);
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

  function handleTriggerAutoDj() {
    if (!socketRef.current || triggeringAutoDj) return;
    setTriggeringAutoDj(true);
    setStatusError(null);
    socketRef.current.emit("queue:trigger_autodj", { roomCode }, (res) => {
      setTriggeringAutoDj(false);
      if (!res.ok) {
        const errMsg = res.error ?? "Could not trigger Auto-DJ";
        setStatusError(errMsg);
        showVoteToast(errMsg, "error");
      } else if (res.data) {
        const msg = `🤖 Auto-DJ added ${res.data.addedCount} ${res.data.addedCount === 1 ? "track" : "tracks"} to queue!`;
        showVoteToast(msg, "success");
      }
    });
  }

  function handleRequeueHistory() {
    if (!socketRef.current || requeuingHistory) return;
    setRequeuingHistory(true);
    setStatusError(null);
    socketRef.current.emit("queue:requeue_history", { roomCode }, (res) => {
      setRequeuingHistory(false);
      if (!res.ok) {
        const errMsg = res.error ?? "Could not re-queue history";
        setStatusError(errMsg);
        showVoteToast(errMsg, "error");
      } else if (res.data) {
        const skippedNote =
          res.data.skippedCount > 0 ? ` (${res.data.skippedCount} already active/skipped)` : "";
        showVoteToast(
          `🔁 Added ${res.data.addedCount} songs from history${skippedNote}.`,
          "success"
        );
      }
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

  function handleClaimOwnership() {
    socketRef.current?.emit("room:claim_ownership", { roomCode }, (res) => {
      if (!res.ok || !res.data) {
        showVoteToast(res.error ?? "Could not link this room", "error");
        return;
      }
      const ownership = res.data;
      setSnapshot((prev) =>
        prev ? { ...prev, ...ownership, room: { ...prev.room, hasOwner: true } } : prev
      );
      showVoteToast("Room linked to your account");
    });
  }

  function handleTakeHost() {
    socketRef.current?.emit("room:take_host", { roomCode }, (res) => {
      if (!res.ok) showVoteToast(res.error ?? "Could not take over as Host", "error");
      else setShowAccount(false);
    });
  }

  function handleEndParty() {
    setShowEndRoomConfirm(true);
  }

  function confirmEndParty() {
    if (!socketRef.current || endingRoom) return;
    setEndingRoom(true);
    socketRef.current.emit("room:end", { roomCode }, (res) => {
      setEndingRoom(false);
      setShowEndRoomConfirm(false);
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

  if (needsPasscode) {
    return (
      <main className="flex min-h-screen items-center justify-center px-4 py-12">
        <form
          onSubmit={handleJoinWithPasscode}
          className="flex w-full max-w-sm flex-col gap-4 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-6"
        >
          <div>
            <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-amber-400">
              <KeyRound className="h-3.5 w-3.5" /> Private Room {roomCode}
            </p>
            <h1 className="mt-1 text-xl font-bold">Enter Room Passcode</h1>
          </div>
          {statusError && (
            <p className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
              {statusError}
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
            className="rounded-xl border border-zinc-700 bg-zinc-950 px-3.5 py-2.5 text-center font-mono text-lg tracking-widest outline-none focus:border-violet-500"
          />
          <button
            type="submit"
            className="rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-violet-500"
          >
            Unlock &amp; Enter Room
          </button>
          <Link href="/" className="text-center text-xs text-zinc-400 hover:text-white">
            Back to Home
          </Link>
        </form>
      </main>
    );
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
          {statusError && (
            <div className="mt-4 flex items-center justify-center gap-2">
              <Link
                href={`/room/${roomCode}/wrapped`}
                className="inline-block rounded-xl bg-zinc-800 px-4 py-2 text-sm font-semibold text-zinc-200 transition hover:bg-zinc-700"
              >
                View Party History
              </Link>
              <Link
                href="/"
                className="inline-block rounded-xl bg-violet-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-violet-500"
              >
                Back to Home
              </Link>
            </div>
          )}
        </div>
      </main>
    );
  }

  const isAdmin = snapshot.self.role === "ADMIN";
  const isModerator = snapshot.self.role === "ADMIN" || snapshot.self.role === "CO_HOST";
  const canEndRoom = isAdmin && (!snapshot.room.hasOwner || Boolean(snapshot.isOwner));
  const canSeeAnalytics = snapshot.room.hasOwner ? Boolean(snapshot.isOwner) : isAdmin;
  const activeUsers = [...snapshot.participants]
    .filter((p) => p.isConnected || p.id === snapshot.self.id)
    .sort((a, b) => {
      const rank = (role: string) => (role === "ADMIN" ? 0 : role === "CO_HOST" ? 1 : 2);
      return rank(a.role) - rank(b.role) || a.nickname.localeCompare(b.nickname);
    });
  const onlineCount = activeUsers.length;
  const nowPlaying = snapshot.playback.nowPlaying;
  const isPlaying = snapshot.playback.isPlaying;
  const { settings, playbackMode, votingMode } = snapshot.room;
  const pendingQueue = snapshot.pendingQueue ?? [];
  const durationSec = nowPlaying?.durationSec ?? 0;
  const venueTheme = resolveVenueTheme(settings);
  const hasVenueBrand = Boolean(settings.venueName?.trim());

  const leaderboard = [...snapshot.participants]
    .filter((p) => p.karmaScore > 0)
    .sort((a, b) => b.karmaScore - a.karmaScore)
    .slice(0, 3);

  return (
    <main className="w-full overflow-x-clip px-3 py-2.5 sm:px-4 sm:py-3.5 lg:px-5">
      {hasVenueBrand && (
        <div
          className="mb-2.5 h-1 w-full rounded-full opacity-90"
          style={{ backgroundColor: venueTheme.brandHex }}
        />
      )}
      <header className="mb-3 flex flex-col gap-2 border-b border-zinc-800 pb-2.5 sm:mb-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3 sm:pb-3">
        <div className="flex min-w-0 items-center justify-between gap-2 sm:justify-start sm:gap-3">
          <div className="flex min-w-0 items-start gap-2.5 sm:gap-3">
            <Link
              href="/"
              className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-zinc-900 text-zinc-300 ring-1 ring-zinc-800 transition hover:bg-zinc-800 hover:text-white"
              title="Back to Home"
              aria-label="Back to Home"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            {hasVenueBrand && settings.venueLogoUrl?.trim() && (
              <img
                src={settings.venueLogoUrl}
                alt={settings.venueName}
                className="mt-0.5 h-10 w-10 shrink-0 rounded-xl bg-white/10 object-contain p-1 ring-1 ring-white/15 sm:h-11 sm:w-11"
              />
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="break-words text-lg font-bold leading-tight sm:text-2xl">
                  {hasVenueBrand ? settings.venueName : snapshot.room.name}
                </h1>
                {settings.unlisted && (
                  <span
                    className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300 ring-1 ring-emerald-500/40"
                    title="Unlisted personal playlist — hidden from public Active Rooms"
                  >
                    <Repeat className="h-3 w-3" /> Personal Playlist
                  </span>
                )}
              </div>
              {hasVenueBrand && settings.venueTagline?.trim() && (
                <p className="mt-0.5 truncate text-xs text-zinc-300">
                  {settings.venueTagline}
                </p>
              )}
              <p className="mt-0.5 text-[11px] text-zinc-400 sm:text-sm">
                <span className="font-mono font-semibold text-violet-400">{roomCode}</span> ·{" "}
                {snapshot.self.role === "ADMIN"
                  ? "Host"
                  : snapshot.self.role === "CO_HOST"
                    ? "Co-Host"
                    : "Guest"}{" "}
                <span className="hidden sm:inline">({snapshot.self.nickname}) · </span>
                <span className="hidden text-zinc-300 sm:inline">
                  {playbackMode === "SYNCED" ? "Synced Mode" : "Host Speaker"}
                </span>
                {snapshot.room.hasPasscode && (
                  <span className="ml-1 inline-flex items-center gap-0.5 text-[11px] text-amber-400 sm:text-xs">
                    · <KeyRound className="h-3 w-3" /> Private
                  </span>
                )}
                {settings.unlisted && (
                  <span className="ml-1 inline-flex items-center gap-0.5 text-[11px] text-zinc-400 sm:text-xs">
                    · <EyeOff className="h-3 w-3" /> Unlisted
                  </span>
                )}
                {settings.loopPlaylist && (
                  <span className="ml-1 inline-flex items-center gap-0.5 text-[11px] text-emerald-400 sm:text-xs">
                    · <Repeat className="h-3 w-3" /> Loop
                  </span>
                )}
                {snapshot.room.hasStaffPin && (
                  <span
                    className="ml-1 inline-flex items-center gap-0.5 text-[11px] text-amber-300 sm:text-xs"
                    title="Venue Ownership Lock active — Staff PIN required to claim Host"
                  >
                    · <ShieldCheck className="h-3 w-3" /> Venue
                  </span>
                )}
              </p>
            </div>
          </div>

          {/* Compact Mobile Header Actions */}
          <div className="flex shrink-0 items-center gap-1.5 sm:hidden">
            {votingMode === "TOKENS" && (
              <div
                className="flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-amber-300 ring-1 ring-amber-500/30"
                title="Vibe Tokens"
              >
                <Zap className="h-3 w-3" /> {snapshot.self.tokensRemaining}
              </div>
            )}
            <button
              type="button"
              onClick={() => setShowMobileMenu((m) => !m)}
              className={`flex items-center justify-center rounded-full p-2 ring-1 transition ${
                showMobileMenu || showSettings
                  ? "bg-violet-600/20 text-violet-300 ring-violet-500/40"
                  : "bg-zinc-900 text-zinc-300 ring-zinc-800"
              }`}
              aria-label="More room options"
              title="More options"
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Mobile Expandable Room Menu */}
        {showMobileMenu && (
          <div className="grid grid-cols-3 gap-2 rounded-xl border border-zinc-800 bg-zinc-900/90 p-2.5 sm:hidden">
            <button
              type="button"
              onClick={() => {
                setShowQrModal(true);
                setShowMobileMenu(false);
              }}
              className="flex items-center justify-center gap-1.5 rounded-lg bg-zinc-950 px-2.5 py-2 text-xs font-medium text-zinc-200 ring-1 ring-zinc-800"
            >
              <QrCode className="h-3.5 w-3.5 text-violet-400" /> QR
            </button>
            <button
              type="button"
              onClick={() => {
                handleCopyInvite();
                setShowMobileMenu(false);
              }}
              className="flex items-center justify-center gap-1.5 rounded-lg bg-zinc-950 px-2.5 py-2 text-xs font-medium text-zinc-200 ring-1 ring-zinc-800"
            >
              {copiedLink ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" /> Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 text-violet-400" /> Invite
                </>
              )}
            </button>
            <Link
              href={`/room/${roomCode}/tv`}
              target="_blank"
              onClick={() => setShowMobileMenu(false)}
              className="flex items-center justify-center gap-1.5 rounded-lg bg-zinc-950 px-2.5 py-2 text-xs font-medium text-zinc-200 ring-1 ring-zinc-800"
            >
              <Tv className="h-3.5 w-3.5 text-fuchsia-400" /> TV
            </Link>
            {snapshot.room.hasStaffPin && !isAdmin && (
              <button
                type="button"
                onClick={() => {
                  setStaffAuthError(null);
                  setStaffPinInput("");
                  setShowStaffModal(true);
                  setShowMobileMenu(false);
                }}
                className="flex items-center justify-center gap-1.5 rounded-lg bg-amber-500/15 px-2.5 py-2 text-xs font-medium text-amber-300 ring-1 ring-amber-500/30"
              >
                <Shield className="h-3.5 w-3.5" /> Staff
              </button>
            )}
            {isModerator && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    handleUpdateSettings({ settings: { queueLocked: !settings.queueLocked } })
                  }
                  className={`flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-medium ring-1 ${
                    settings.queueLocked
                      ? "bg-amber-500/20 text-amber-300 ring-amber-500/40"
                      : "bg-zinc-950 text-zinc-200 ring-zinc-800"
                  }`}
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
                  type="button"
                  onClick={() => {
                    setShowSettings((s) => !s);
                    setShowMobileMenu(false);
                  }}
                  className={`flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-medium ring-1 ${
                    showSettings
                      ? "bg-violet-600/20 text-violet-300 ring-violet-500/40"
                      : "bg-zinc-950 text-zinc-200 ring-zinc-800"
                  }`}
                >
                  <Settings className="h-3.5 w-3.5" /> Rules
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowVenueStudio(true);
                    setShowMobileMenu(false);
                  }}
                  className="flex items-center justify-center gap-1.5 rounded-lg bg-zinc-950 px-2.5 py-2 text-xs font-medium text-zinc-200 ring-1 ring-zinc-800"
                >
                  <Building2 className="h-3.5 w-3.5 text-violet-400" /> Venue
                </button>
              </>
            )}
            {canSeeAnalytics && (
              <button
                type="button"
                onClick={() => {
                  setShowAnalytics(true);
                  setShowMobileMenu(false);
                }}
                className="flex items-center justify-center gap-1.5 rounded-lg bg-zinc-950 px-2.5 py-2 text-xs font-medium text-zinc-200 ring-1 ring-zinc-800"
              >
                <BarChart3 className="h-3.5 w-3.5 text-violet-400" /> Stats
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setShowAccount(true);
                setShowMobileMenu(false);
              }}
              className="flex items-center justify-center gap-1.5 rounded-lg bg-zinc-950 px-2.5 py-2 text-xs font-medium text-zinc-200 ring-1 ring-zinc-800"
            >
              <UserRound className="h-3.5 w-3.5 text-violet-400" /> {account ? "Account" : "Sign in"}
            </button>
            {canEndRoom && (
              <button
                type="button"
                onClick={() => {
                  setShowMobileMenu(false);
                  handleEndParty();
                }}
                className="flex items-center justify-center gap-1.5 rounded-lg bg-rose-500/15 px-2.5 py-2 text-xs font-medium text-rose-300 ring-1 ring-rose-500/30"
              >
                <Power className="h-3.5 w-3.5" /> End
              </button>
            )}
          </div>
        )}

        {/* Desktop Header Actions */}
        <div className="hidden flex-wrap items-center gap-2 sm:flex">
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
          {snapshot.room.hasStaffPin && !isAdmin && (
            <button
              type="button"
              onClick={() => {
                setStaffAuthError(null);
                setStaffPinInput("");
                setShowStaffModal(true);
              }}
              className="flex items-center gap-1.5 rounded-full bg-amber-500/15 px-3.5 py-1.5 text-xs font-medium text-amber-300 ring-1 ring-amber-500/30 transition hover:bg-amber-500/25"
              title="Staff Login with Venue PIN"
            >
              <Shield className="h-3.5 w-3.5" /> Staff
            </button>
          )}
          {isModerator && (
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
                onClick={() => setShowVenueStudio(true)}
                className="flex items-center gap-1.5 rounded-full bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-zinc-300 ring-1 ring-zinc-800 transition hover:bg-zinc-800"
                title="Open Venue Branding Studio"
              >
                <Building2 className="h-3.5 w-3.5 text-violet-400" /> Venue
              </button>
            </>
          )}
          {canSeeAnalytics && (
            <button
              type="button"
              onClick={() => setShowAnalytics(true)}
              className="flex items-center gap-1.5 rounded-full bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-zinc-300 ring-1 ring-zinc-800 transition hover:bg-zinc-800"
              title="Peak hours, top songs and skip rates"
            >
              <BarChart3 className="h-3.5 w-3.5 text-violet-400" /> Stats
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowAccount(true)}
            className="flex items-center gap-1.5 rounded-full bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-zinc-300 ring-1 ring-zinc-800 transition hover:bg-zinc-800"
          >
            <UserRound className="h-3.5 w-3.5 text-violet-400" /> {account ? "Account" : "Sign in"}
          </button>
          {canEndRoom && (
            <button
              onClick={handleEndParty}
              className="flex items-center gap-1.5 rounded-full bg-rose-500/15 px-3.5 py-1.5 text-xs font-medium text-rose-300 ring-1 ring-rose-500/30 transition hover:bg-rose-500/25"
              title="End party and show Party Wrapped"
            >
              <Power className="h-3.5 w-3.5" /> End
            </button>
          )}
        </div>
      </header>

      {/* Branded Venue Guest Bar (Menu Link, 1-Tap Free Wi-Fi, Social Handle) */}
      {(settings.venueMenuUrl?.trim() ||
        settings.venueWifiName?.trim() ||
        settings.venueSocialHandle?.trim()) && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          {settings.venueMenuUrl?.trim() && (
            <a
              href={settings.venueMenuUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:opacity-90"
              style={{ backgroundColor: venueTheme.brandHex }}
            >
              <ExternalLink className="h-3.5 w-3.5" /> View Menu
            </a>
          )}
          {settings.venueWifiName?.trim() && (
            <button
              type="button"
              onClick={() => setShowWifiInfo((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-full border border-zinc-800 bg-zinc-900/90 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800"
            >
              <Wifi className="h-3.5 w-3.5" style={{ color: venueTheme.brandHex }} />
              {showWifiInfo ? (
                <span>
                  <strong>{settings.venueWifiName}</strong>
                  {settings.venueWifiPassword?.trim() ? (
                    <>
                      {" · "}
                      <span className="font-mono text-zinc-300">{settings.venueWifiPassword}</span>
                    </>
                  ) : null}
                </span>
              ) : (
                <span>Free Wi-Fi</span>
              )}
            </button>
          )}
          {settings.venueSocialHandle?.trim() && (
            <span className="inline-flex items-center rounded-full border border-zinc-800 bg-zinc-900/60 px-3 py-1.5 text-xs font-medium text-zinc-300">
              {settings.venueSocialHandle}
            </span>
          )}
        </div>
      )}

      {/* Host / Co-Host Room Rules Modal (overlay — never shifts or scrolls the page) */}
      {isModerator && showSettings && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm sm:p-4"
          onClick={() => setShowSettings(false)}
        >
          <div
            className="flex max-h-[88dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex shrink-0 items-center justify-between border-b border-zinc-800 px-4 py-3">
              <div className="flex items-center gap-2">
                <Settings className="h-4 w-4 text-violet-400" />
                <h2 className="text-sm font-bold text-white">Room Rules &amp; Settings</h2>
              </div>
              <button
                type="button"
                onClick={() => setShowSettings(false)}
                className="rounded-lg p-1 text-zinc-400 transition hover:bg-zinc-800 hover:text-white"
                aria-label="Close room rules"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Compact Scrollable Body */}
            <div className="space-y-3 overflow-y-auto p-4">
              {/* Modes: Playback & Voting side-by-side */}
              <div className="grid gap-2.5 sm:grid-cols-2">
                <div className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800/80 bg-zinc-950/60 px-3 py-2">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-300">
                      Playback
                    </p>
                    <p className="text-[10px] text-zinc-500">One speaker or all phones</p>
                  </div>
                  <div className="flex rounded-lg bg-zinc-900 p-0.5 ring-1 ring-zinc-800">
                    <button
                      type="button"
                      onClick={() => handleUpdateSettings({ playbackMode: "HOST_ONLY" })}
                      className={`flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition ${
                        playbackMode === "HOST_ONLY"
                          ? "bg-violet-600 text-white"
                          : "text-zinc-400 hover:text-white"
                      }`}
                    >
                      <Radio className="h-3 w-3" /> Host
                    </button>
                    <button
                      type="button"
                      onClick={() => handleUpdateSettings({ playbackMode: "SYNCED" })}
                      className={`flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition ${
                        playbackMode === "SYNCED"
                          ? "bg-violet-600 text-white"
                          : "text-zinc-400 hover:text-white"
                      }`}
                    >
                      <Headphones className="h-3 w-3" /> Synced
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800/80 bg-zinc-950/60 px-3 py-2">
                  <div>
                    <p className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-300">
                      <Coins className="h-3 w-3 text-amber-400" /> Voting
                    </p>
                    <p className="text-[10px] text-zinc-500">Classic ±1 or Vibe Tokens</p>
                  </div>
                  <div className="flex rounded-lg bg-zinc-900 p-0.5 ring-1 ring-zinc-800">
                    <button
                      type="button"
                      onClick={() => handleUpdateSettings({ votingMode: "CLASSIC" })}
                      className={`rounded-md px-2 py-1 text-[11px] font-medium transition ${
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
                      className={`flex items-center gap-0.5 rounded-md px-2 py-1 text-[11px] font-medium transition ${
                        votingMode === "TOKENS"
                          ? "bg-amber-500 text-zinc-950"
                          : "text-zinc-400 hover:text-white"
                      }`}
                    >
                      <Zap className="h-3 w-3" /> Tokens
                    </button>
                  </div>
                </div>
              </div>

              {/* Compact 2-Column Feature Toggles */}
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800/80 bg-zinc-950/60 px-3 py-2">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
                      <Users className="h-3.5 w-3.5 shrink-0 text-sky-400" /> Fair Rotation
                    </p>
                    <p className="text-[10px] text-zinc-500">
                      Guests take turns; votes pick each guest&apos;s next song
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label="Fair Rotation"
                    aria-pressed={Boolean(settings.fairRotation)}
                    onClick={() =>
                      handleUpdateSettings({
                        settings: { fairRotation: !settings.fairRotation },
                      })
                    }
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
                      settings.fairRotation
                        ? "bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/40"
                        : "bg-zinc-800 text-zinc-400"
                    }`}
                  >
                    {settings.fairRotation ? "On" : "Off"}
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800/80 bg-zinc-950/60 px-3 py-2">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
                      <Scissors className="h-3.5 w-3.5 shrink-0 text-emerald-400" /> SponsorBlock
                    </p>
                    <p className="truncate text-[10px] text-zinc-500">Skip non-music intros/outros</p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      handleUpdateSettings({
                        settings: { sponsorBlockEnabled: !settings.sponsorBlockEnabled },
                      })
                    }
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
                      settings.sponsorBlockEnabled
                        ? "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40"
                        : "bg-zinc-800 text-zinc-400"
                    }`}
                  >
                    {settings.sponsorBlockEnabled ? "On" : "Off"}
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800/80 bg-zinc-950/60 px-3 py-2">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
                      <Bot className="h-3.5 w-3.5 shrink-0 text-violet-400" /> Auto-DJ Filler
                    </p>
                    <p className="truncate text-[10px] text-zinc-500">Auto-queue 2 tracks when empty</p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      handleUpdateSettings({
                        settings: { autoDjEnabled: !settings.autoDjEnabled },
                      })
                    }
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
                      settings.autoDjEnabled
                        ? "bg-violet-500/20 text-violet-300 ring-1 ring-violet-500/40"
                        : "bg-zinc-800 text-zinc-400"
                    }`}
                  >
                    {settings.autoDjEnabled ? "On" : "Off"}
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800/80 bg-zinc-950/60 px-3 py-2">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
                      <EyeOff className="h-3.5 w-3.5 shrink-0 text-fuchsia-400" /> Mystery Mode
                    </p>
                    <p className="truncate text-[10px] text-zinc-500">Hide DJ until song ends (+10 karma)</p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      handleUpdateSettings({
                        settings: { mysteryMode: !settings.mysteryMode },
                      })
                    }
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
                      settings.mysteryMode
                        ? "bg-fuchsia-500/20 text-fuchsia-300 ring-1 ring-fuchsia-500/40"
                        : "bg-zinc-800 text-zinc-400"
                    }`}
                  >
                    {settings.mysteryMode ? "On" : "Off"}
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800/80 bg-zinc-950/60 px-3 py-2">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
                      <Volume2 className="h-3.5 w-3.5 shrink-0 text-indigo-400" /> Smooth Fade
                    </p>
                    <p className="truncate text-[10px] text-zinc-500">3s fade-out / fade-in transitions</p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      handleUpdateSettings({
                        settings: { smoothFadeEnabled: !settings.smoothFadeEnabled },
                      })
                    }
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
                      settings.smoothFadeEnabled
                        ? "bg-indigo-500/20 text-indigo-300 ring-1 ring-indigo-500/40"
                        : "bg-zinc-800 text-zinc-400"
                    }`}
                  >
                    {settings.smoothFadeEnabled ? "On" : "Off"}
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800/80 bg-zinc-950/60 px-3 py-2">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
                      <Repeat className="h-3.5 w-3.5 shrink-0 text-emerald-400" /> Loop Playlist
                    </p>
                    <p className="truncate text-[10px] text-zinc-500">Repeat played songs when queue ends</p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      handleUpdateSettings({
                        settings: { loopPlaylist: !settings.loopPlaylist },
                      })
                    }
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
                      settings.loopPlaylist
                        ? "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40"
                        : "bg-zinc-800 text-zinc-400"
                    }`}
                  >
                    {settings.loopPlaylist ? "On" : "Off"}
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800/80 bg-zinc-950/60 px-3 py-2">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
                      <EyeOff className="h-3.5 w-3.5 shrink-0 text-zinc-400" /> Unlisted Room
                    </p>
                    <p className="truncate text-[10px] text-zinc-500">Hide from Home Active Rooms list</p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      handleUpdateSettings({
                        settings: { unlisted: !settings.unlisted },
                      })
                    }
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
                      settings.unlisted
                        ? "bg-violet-500/20 text-violet-300 ring-1 ring-violet-500/40"
                        : "bg-zinc-800 text-zinc-400"
                    }`}
                  >
                    {settings.unlisted ? "On" : "Off"}
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800/80 bg-zinc-950/60 px-3 py-2">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
                      <Pin className="h-3.5 w-3.5 shrink-0 text-sky-400" /> Keep Active
                    </p>
                    <p className="truncate text-[10px] text-zinc-500">Stay listed on Home with 0 users</p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      handleUpdateSettings({
                        settings: { keepActive: !settings.keepActive },
                      })
                    }
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
                      settings.keepActive
                        ? "bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/40"
                        : "bg-zinc-800 text-zinc-400"
                    }`}
                  >
                    {settings.keepActive ? "On" : "Off"}
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800/80 bg-zinc-950/60 px-3 py-2">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
                      <Radio className="h-3.5 w-3.5 shrink-0 text-emerald-400" /> Play When Empty
                    </p>
                    <p className="truncate text-[10px] text-zinc-500">Keep advancing like live radio</p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      handleUpdateSettings({
                        settings: { keepPlayingWhenEmpty: !settings.keepPlayingWhenEmpty },
                      })
                    }
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
                      settings.keepPlayingWhenEmpty
                        ? "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40"
                        : "bg-zinc-800 text-zinc-400"
                    }`}
                  >
                    {settings.keepPlayingWhenEmpty ? "On" : "Off"}
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-500/25 bg-amber-500/5 px-3 py-2 sm:col-span-2">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-200">
                      <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-amber-400" /> Staff Approval Queue
                    </p>
                    <p className="truncate text-[10px] text-zinc-400">
                      Guest song requests wait for Host/Co-Host approval before queueing
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      handleUpdateSettings({
                        settings: { approvalRequired: !settings.approvalRequired },
                      })
                    }
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
                      settings.approvalRequired
                        ? "bg-amber-500/25 text-amber-200 ring-1 ring-amber-400/50"
                        : "bg-zinc-800 text-zinc-400"
                    }`}
                  >
                    {settings.approvalRequired ? "On" : "Off"}
                  </button>
                </div>
              </div>

              {/* Compact Sliders Row */}
              <div className="grid gap-2.5 rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3 sm:grid-cols-3">
                <div className="flex flex-col gap-1.5 text-xs text-zinc-400">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px]">
                      Max songs{" "}
                      <strong className="text-zinc-200">
                        {settings.maxSongsPerUser > 0 ? settings.maxSongsPerUser : "Off"}
                      </strong>
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        handleUpdateSettings({
                          settings: { maxSongsPerUser: settings.maxSongsPerUser > 0 ? 0 : 5 },
                        })
                      }
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold transition ${
                        settings.maxSongsPerUser > 0
                          ? "bg-violet-500/20 text-violet-300 ring-1 ring-violet-500/40"
                          : "bg-zinc-800 text-zinc-400"
                      }`}
                    >
                      {settings.maxSongsPerUser > 0 ? "On" : "Off"}
                    </button>
                  </div>
                  {settings.maxSongsPerUser > 0 && (
                    <input
                      type="range"
                      min={1}
                      max={15}
                      value={settings.maxSongsPerUser}
                      onChange={(e) =>
                        handleUpdateSettings({
                          settings: { maxSongsPerUser: Number(e.target.value) },
                        })
                      }
                      className="accent-violet-500"
                    />
                  )}
                </div>

                <div className="flex flex-col gap-1.5 text-xs text-zinc-400">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px]">
                      Max length{" "}
                      <strong className="text-zinc-200">
                        {settings.maxSongDurationSec > 0
                          ? `${Math.round(settings.maxSongDurationSec / 60)}m`
                          : "Off"}
                      </strong>
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        handleUpdateSettings({
                          settings: { maxSongDurationSec: settings.maxSongDurationSec > 0 ? 0 : 600 },
                        })
                      }
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold transition ${
                        settings.maxSongDurationSec > 0
                          ? "bg-violet-500/20 text-violet-300 ring-1 ring-violet-500/40"
                          : "bg-zinc-800 text-zinc-400"
                      }`}
                    >
                      {settings.maxSongDurationSec > 0 ? "On" : "Off"}
                    </button>
                  </div>
                  {settings.maxSongDurationSec > 0 && (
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
                  )}
                </div>

                <label className="flex flex-col gap-1.5 text-xs text-zinc-400">
                  <span className="text-[11px]">
                    Skip threshold{" "}
                    <strong className="text-zinc-200">
                      {Math.round(settings.skipThresholdRatio * 100)}%
                    </strong>
                  </span>
                  <input
                    type="range"
                    min={20}
                    max={80}
                    step={10}
                    value={Math.round(settings.skipThresholdRatio * 100)}
                    onChange={(e) =>
                      handleUpdateSettings({
                        settings: { skipThresholdRatio: Number(e.target.value) / 100 },
                      })
                    }
                    className="accent-violet-500"
                  />
                </label>
              </div>

              {/* Venue Branding Studio Launcher */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-violet-500/30 bg-violet-500/10 p-3">
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 text-xs font-bold text-white">
                    <Building2 className="h-3.5 w-3.5 text-violet-300" /> Venue Branding Studio
                    {snapshot.room.hasStaffPin && (
                      <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold text-amber-300 ring-1 ring-amber-500/40">
                        PIN Locked
                      </span>
                    )}
                  </p>
                  <p className="mt-0.5 text-[11px] text-zinc-300">
                    Upload logo, choose TV themes, add photo promo cards, Wi-Fi, menu link &amp; Staff PIN.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowSettings(false);
                    setShowVenueStudio(true);
                  }}
                  className="shrink-0 rounded-xl bg-violet-600 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-violet-500"
                >
                  Open Venue Studio
                </button>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="flex shrink-0 justify-end border-t border-zinc-800 px-4 py-2.5">
              <button
                type="button"
                onClick={() => setShowSettings(false)}
                className="rounded-xl bg-violet-600 px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-violet-500"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {!hostConnected && !isAdmin && (
        <div className="mb-4 flex items-center gap-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-sm text-amber-200">
          <WifiOff className="h-4 w-4 shrink-0" />
          <span>Host is currently offline — waiting for a host to connect.</span>
        </div>
      )}

      {statusError && (
        <div className="mb-4 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-sm text-red-300">
          {statusError}
        </div>
      )}

      {/* Two-Column Full-Width Room Layout: Video + Controls on Left, Queue / Auto-DJ / Lyrics on Right */}
      <div className="grid items-start gap-3.5 sm:gap-4 lg:grid-cols-[minmax(0,1.45fr)_minmax(380px,1fr)] xl:grid-cols-[minmax(0,1.5fr)_minmax(460px,1fr)]">
        {/* Left Column: Now Playing + Leaderboard */}
        <div className="min-w-0">
          {/* Now Playing */}
          <section className="mb-2.5 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-2.5 sm:mb-3 sm:p-3.5">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-violet-400">
                  Now Playing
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
                    className="hidden items-center gap-1 rounded-full bg-violet-500/15 px-2 py-0.5 text-[11px] font-medium text-violet-300 sm:inline-flex"
                    title="Non-music intros/outros will be auto-skipped"
                  >
                    <Scissors className="h-3 w-3" /> SponsorBlock ({nowPlaying.skipSegments.length})
                  </span>
                )}
              </div>
              {nowPlaying && (
                <div className="flex items-center gap-1.5 sm:gap-2">
                  <button
                    type="button"
                    onClick={() => setCinemaMode((c) => !c)}
                    className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                      cinemaMode
                        ? "bg-violet-600 text-white"
                        : "bg-zinc-800 text-zinc-200 hover:bg-zinc-700"
                    }`}
                    title="Cinema Mode (Fullscreen Video)"
                    aria-label="Cinema Mode (Fullscreen Video)"
                  >
                    <Maximize2 className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Cinema</span>
                  </button>
                  {hasLocalPlayer && (
                    <button
                      type="button"
                      onClick={() => setIsMuted((m) => !m)}
                      className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                        isMuted
                          ? "bg-rose-500/20 text-rose-300 ring-1 ring-rose-500/40"
                          : "bg-zinc-800 text-zinc-200 hover:bg-zinc-700"
                      }`}
                      title={isMuted ? "Unmute audio" : "Mute audio"}
                      aria-label={isMuted ? "Unmute audio" : "Mute audio"}
                    >
                      {isMuted ? (
                        <>
                          <VolumeX className="h-3.5 w-3.5" />
                          <span className="hidden sm:inline">Muted</span>
                        </>
                      ) : (
                        <>
                          <Volume2 className="h-3.5 w-3.5" />
                          <span className="hidden sm:inline">Mute</span>
                        </>
                      )}
                    </button>
                  )}
                  <button
                    onClick={() => setRightTab((t) => (t === "lyrics" ? "queue" : "lyrics"))}
                    className={`hidden items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition sm:flex ${
                      rightTab === "lyrics"
                        ? "bg-violet-600/25 text-violet-300 ring-1 ring-violet-500/40"
                        : "bg-zinc-800 text-zinc-200 hover:bg-zinc-700"
                    }`}
                  >
                    <Mic2 className="h-3.5 w-3.5" /> {rightTab === "lyrics" ? "Show Queue" : "Lyrics"}
                  </button>
                  {isModerator && (
                    <>
                      <button
                        onClick={() => {
                          playbackClockRef.current.setTime(0);
                          handlePlaybackControl("seek", 0);
                        }}
                        className="flex items-center gap-1 rounded-lg bg-zinc-800 px-2.5 py-1.5 text-xs font-medium transition hover:bg-zinc-700"
                        title="Restart current track"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() => handlePlaybackControl(isPlaying ? "pause" : "play")}
                        className="flex items-center gap-1.5 rounded-lg bg-zinc-800 px-2.5 py-1.5 text-xs font-medium transition hover:bg-zinc-700 sm:px-3"
                      >
                        {isPlaying ? (
                          <>
                            <Pause className="h-3.5 w-3.5" />
                            <span className="hidden sm:inline">Pause</span>
                          </>
                        ) : (
                          <>
                            <Play className="h-3.5 w-3.5" />
                            <span className="hidden sm:inline">Play</span>
                          </>
                        )}
                      </button>
                      <button
                        onClick={() => handlePlaybackControl("skip")}
                        className="flex items-center gap-1.5 rounded-lg bg-zinc-800 px-2.5 py-1.5 text-xs font-medium transition hover:bg-zinc-700 sm:px-3"
                      >
                        <SkipForward className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">Skip</span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
            {nowPlaying ? (
              <>
                <div className="flex flex-col gap-2.5 sm:gap-3">
                  {/* Video / Artwork wrapper: switches to fixed edge-to-edge Cinema Mode without unmounting player */}
                  <div
                    className={
                      cinemaMode
                        ? "fixed inset-0 z-50 flex flex-col bg-black"
                        : "w-full"
                    }
                  >
                    {cinemaMode && (
                      <div className="absolute inset-x-0 top-0 z-20 flex items-center justify-between gap-3 bg-gradient-to-b from-black/85 via-black/45 to-transparent px-4 py-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-white sm:text-base">
                            {nowPlaying.title}
                          </p>
                          <p className="truncate text-xs text-zinc-300">
                            {nowPlaying.channelName}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setCinemaSubtitles((s) => !s)}
                            className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold backdrop-blur-md transition ${
                              cinemaSubtitles
                                ? "bg-violet-600/35 text-violet-200 ring-1 ring-violet-400/50"
                                : "bg-zinc-900/80 text-zinc-300 ring-1 ring-white/15 hover:bg-zinc-800"
                            }`}
                            title={cinemaSubtitles ? "Hide karaoke subtitles" : "Show karaoke subtitles"}
                          >
                            <Mic2 className="h-3.5 w-3.5" />
                            <span className="hidden sm:inline">Lyrics</span>
                          </button>
                          {hasLocalPlayer && (
                            <button
                              type="button"
                              onClick={() => setIsMuted((m) => !m)}
                              className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold backdrop-blur-md transition ${
                                isMuted
                                  ? "bg-rose-500/30 text-rose-200 ring-1 ring-rose-400/50"
                                  : "bg-zinc-900/80 text-zinc-100 ring-1 ring-white/15 hover:bg-zinc-800"
                              }`}
                              title={isMuted ? "Unmute" : "Mute"}
                            >
                              {isMuted ? (
                                <VolumeX className="h-3.5 w-3.5" />
                              ) : (
                                <Volume2 className="h-3.5 w-3.5" />
                              )}
                            </button>
                          )}
                          {isModerator && (
                            <>
                              <button
                                type="button"
                                onClick={() => handlePlaybackControl(isPlaying ? "pause" : "play")}
                                className="flex items-center gap-1 rounded-lg bg-zinc-900/80 px-2.5 py-1.5 text-xs font-semibold text-zinc-100 ring-1 ring-white/15 backdrop-blur-md transition hover:bg-zinc-800"
                              >
                                {isPlaying ? (
                                  <Pause className="h-3.5 w-3.5" />
                                ) : (
                                  <Play className="h-3.5 w-3.5" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => handlePlaybackControl("skip")}
                                className="flex items-center gap-1 rounded-lg bg-zinc-900/80 px-2.5 py-1.5 text-xs font-semibold text-zinc-100 ring-1 ring-white/15 backdrop-blur-md transition hover:bg-zinc-800"
                                title="Skip track"
                              >
                                <SkipForward className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => setCinemaMode(false)}
                            className="flex items-center gap-1.5 rounded-lg bg-violet-600/90 px-3 py-1.5 text-xs font-semibold text-white shadow-lg backdrop-blur-md transition hover:bg-violet-500"
                            title="Exit Cinema Mode (Esc)"
                          >
                            <Minimize2 className="h-3.5 w-3.5" />
                            <span>Exit Cinema</span>
                          </button>
                        </div>
                      </div>
                    )}

                    <div className={cinemaMode ? "h-full w-full flex-1" : "w-full"}>
                      {isAdmin || playbackMode === "SYNCED" ? (
                        <YouTubePlayer
                          key={isAdmin ? "host" : "synced_guest"}
                          mode={isAdmin ? "host" : "synced_guest"}
                          fullWidth
                          cinemaMode={cinemaMode}
                          videoId={nowPlaying.youtubeVideoId}
                          trackTitle={nowPlaying.title}
                          trackArtist={nowPlaying.channelName}
                          trackThumbnail={nowPlaying.thumbnailUrl}
                          isPlaying={isPlaying}
                          offsetSec={snapshot.playback.offsetSec}
                          startedAtServerMs={snapshot.playback.startedAtServerMs}
                          serverTimeOffsetMs={serverTimeOffsetMs}
                          skipSegments={nowPlaying.skipSegments}
                          sponsorBlockEnabled={settings.sponsorBlockEnabled}
                          smoothFadeEnabled={settings.smoothFadeEnabled}
                          muted={isMuted}
                          onEnded={
                            isAdmin
                              ? () => handlePlaybackControl("ended", undefined, nowPlaying.id)
                              : undefined
                          }
                          onSkip={isAdmin ? () => handlePlaybackControl("skip") : undefined}
                          onError={isAdmin ? handlePlayerError : undefined}
                          onPlayStateChange={
                            isAdmin
                              ? (playing, currentTimeSec) =>
                                  handlePlaybackControl(
                                    playing ? "play" : "pause",
                                    currentTimeSec,
                                    nowPlaying.id
                                  )
                              : undefined
                          }
                          onPositionReport={
                            isAdmin
                              ? (currentTimeSec) =>
                                  handlePlaybackControl("seek", currentTimeSec, nowPlaying.id)
                              : undefined
                          }
                          onSponsorSkip={handleSponsorSkip}
                          onTimeUpdate={(t) => playbackClockRef.current.setTime(t)}
                        />
                      ) : (
                        <img
                          src={nowPlaying.thumbnailUrl}
                          alt={nowPlaying.title}
                          className={
                            cinemaMode
                              ? "h-full w-full object-contain"
                              : "aspect-video w-full rounded-xl object-cover"
                          }
                        />
                      )}
                    </div>

                    {cinemaMode && cinemaSubtitles && (
                      <CinemaLyricsOverlay
                        title={nowPlaying.title}
                        channelName={nowPlaying.channelName}
                        timeClock={playbackClockRef.current}
                      />
                    )}

                    {cinemaMode && snapshot.queue[0] && (
                      <div className="pointer-events-none absolute bottom-3 right-4 z-20 hidden max-w-xs items-center gap-2 rounded-full border border-white/15 bg-black/70 px-3 py-1 text-[11px] text-zinc-200 backdrop-blur-md sm:flex">
                        <span className="shrink-0 font-semibold text-violet-300">Up Next:</span>
                        <span className="truncate">{snapshot.queue[0].title}</span>
                      </div>
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <h2 className="min-w-0 break-words text-sm font-semibold leading-snug sm:text-lg">
                        {nowPlaying.title}
                      </h2>
                      <FavoriteButton
                        song={{
                          youtubeVideoId: nowPlaying.youtubeVideoId,
                          title: nowPlaying.title,
                          channelName: nowPlaying.channelName,
                          durationSec: nowPlaying.durationSec,
                        }}
                      />
                    </div>
                    <p className="mt-0.5 break-words text-xs text-zinc-400">
                      {nowPlaying.channelName} ·{" "}
                      <span className="text-zinc-500">
                        {nowPlaying.isAutoDj
                          ? "🤖 Auto-DJ"
                          : `Added by ${nowPlaying.addedByNickname}`}
                      </span>
                    </p>

                    {nowPlaying.dedication && (
                      <p className="mt-1.5 inline-flex items-center gap-1.5 rounded-full bg-pink-500/15 px-2.5 py-0.5 text-[11px] font-medium text-pink-200 ring-1 ring-pink-500/30">
                        <MessageSquareHeart className="h-3 w-3 shrink-0" />
                        <span>&ldquo;{nowPlaying.dedication}&rdquo;</span>
                      </p>
                    )}

                    <TrackProgressBar
                      clock={playbackClockRef.current}
                      durationSec={durationSec}
                      isModerator={isModerator}
                      hasLocalPlayer={hasLocalPlayer}
                      onSeek={(targetSec) => handlePlaybackControl("seek", targetSec)}
                    />

                    {/* Mobile Toggle for Reactions & Skip Vote (keeps focus on Now Playing, Lyrics & Queue) */}
                    <button
                      type="button"
                      onClick={() => setShowMobileExtras((v) => !v)}
                      className="mt-2 flex w-full items-center justify-between rounded-xl border border-zinc-800/70 bg-zinc-950/50 px-3 py-1.5 text-xs font-medium text-zinc-400 sm:hidden"
                    >
                      <span className="flex items-center gap-1.5">
                        <Smile className="h-3.5 w-3.5 text-amber-400" />
                        <span>React &amp; Skip</span>
                        {snapshot.skipState.skipCount > 0 && (
                          <span className="rounded-full bg-rose-500/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-rose-300">
                            {snapshot.skipState.skipCount}/{snapshot.skipState.requiredNetSkips}
                          </span>
                        )}
                      </span>
                      {showMobileExtras ? (
                        <ChevronUp className="h-3.5 w-3.5 text-zinc-400" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
                      )}
                    </button>

                    {/* Compact Single-Row Reactions + Skip Bar */}
                    <div
                      className={`${
                        showMobileExtras ? "flex" : "hidden"
                      } mt-2 flex-wrap items-center justify-between gap-2 border-t border-zinc-800/60 pt-2 sm:mt-2.5 sm:flex sm:pt-2.5`}
                    >
                      <ReactionBar onSend={handleSendReaction} />
                      <SkipTugOfWar
                        skipState={snapshot.skipState}
                        myChoice={mySkipChoice}
                        onVote={handleSkipVote}
                      />
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <div className="flex aspect-video w-full flex-col items-center justify-center rounded-xl border border-dashed border-zinc-800 bg-zinc-950/60 p-6 text-center">
                <p className="text-sm font-medium text-zinc-300">No song playing yet</p>
                <p className="mt-1 text-xs text-zinc-500">
                  Search YouTube or paste a video / playlist URL below to get the party started!
                </p>
              </div>
            )}
          </section>

          {/* Subtle Inline Top DJs Strip (Desktop) */}
          {leaderboard.length > 0 && (
            <div className="hidden flex-wrap items-center gap-x-3 gap-y-1 px-1 text-[11px] text-zinc-400 sm:flex">
              <span className="inline-flex items-center gap-1 font-semibold uppercase tracking-wider text-amber-400/90">
                <Crown className="h-3 w-3" /> Top DJs
              </span>
              {leaderboard.map((dj, idx) => (
                <span key={dj.id} className={idx === 0 ? "font-medium text-amber-200" : "text-zinc-400"}>
                  {idx === 0 ? "👑 " : `#${idx + 1} `}
                  {dj.nickname}
                  <span className="ml-1 font-mono text-[10px] text-zinc-500">({dj.karmaScore})</span>
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Right Column: Search/Add on top, followed by Up Next Queue OR Synced Lyrics */}
        <aside className="min-w-0 lg:sticky lg:top-6">
          {/* Add Song / Search / Playlist Import Panel */}
          <AddSongPanel
            roomCode={roomCode}
            autoDjPrefKey={`${settings.autoDjLanguage ?? ""}|${settings.autoDjGenre ?? ""}|${settings.autoDjArtists ?? ""}`}
            isAdmin={isModerator}
            disabled={settings.queueLocked && !isModerator}
            lockedForGuest={settings.queueLocked && !isModerator}
            adding={adding}
            nowPlayingVideoId={nowPlaying?.youtubeVideoId ?? null}
            queuedVideoIds={
              new Set([
                ...snapshot.queue.map((q) => q.youtubeVideoId),
                ...pendingQueue.map((p) => p.youtubeVideoId),
              ])
            }
            onAddSong={handleAddSong}
            onImportPlaylist={handleImportPlaylist}
          />

          <div className="mb-3 flex items-center justify-between gap-1 rounded-xl border border-zinc-800 bg-zinc-900/80 p-1">
            <button
              type="button"
              onClick={() => setRightTab("queue")}
              className={`flex flex-[1.3] items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold transition sm:flex-1 ${
                rightTab === "queue"
                  ? "bg-violet-600 text-white shadow-sm"
                  : "text-zinc-400 hover:text-white"
              }`}
            >
              <span>Queue</span>
              <span
                className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] ${
                  rightTab === "queue" ? "bg-white/20 text-white" : "bg-zinc-800 text-zinc-400"
                }`}
              >
                {snapshot.queue.length}
              </span>
              {pendingQueue.length > 0 && (
                <span
                  className="rounded-full bg-amber-500 px-1.5 py-0.5 font-mono text-[10px] font-bold text-zinc-950"
                  title={`${pendingQueue.length} pending approval`}
                >
                  +{pendingQueue.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setRightTab("lyrics")}
              disabled={!nowPlaying}
              className={`flex flex-[1.05] items-center justify-center gap-1 rounded-lg px-2 py-2 text-xs font-semibold transition disabled:opacity-40 sm:flex-1 ${
                rightTab === "lyrics"
                  ? "bg-violet-600 text-white shadow-sm"
                  : "text-zinc-400 hover:text-white"
              }`}
            >
              <Mic2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Lyrics</span>
            </button>
            <button
              type="button"
              onClick={() => setRightTab("autodj")}
              className={`flex flex-[0.95] items-center justify-center gap-1 rounded-lg px-2 py-2 text-xs font-semibold transition sm:flex-1 ${
                rightTab === "autodj"
                  ? "bg-violet-600 text-white shadow-sm"
                  : "text-zinc-400 hover:text-white"
              }`}
              title="Auto-DJ Preferences"
              aria-label="Auto-DJ Preferences"
            >
              <Bot className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Auto-DJ</span>
              {settings.autoDjEnabled && (
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setRightTab("users")}
              className={`flex flex-[0.85] items-center justify-center gap-1 rounded-lg px-2 py-2 text-xs font-semibold transition sm:flex-1 ${
                rightTab === "users"
                  ? "bg-violet-600 text-white shadow-sm"
                  : "text-zinc-400 hover:text-white"
              }`}
              title="Active Users"
              aria-label="Active Users"
            >
              <Users className="h-3.5 w-3.5" />
              <span className="hidden xl:inline">Users</span>
              <span
                className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] ${
                  rightTab === "users" ? "bg-white/20 text-white" : "bg-zinc-800 text-zinc-400"
                }`}
              >
                {onlineCount}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setRightTab("chat")}
              className={`flex flex-[0.8] items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-semibold transition sm:flex-1 ${
                rightTab === "chat"
                  ? "bg-violet-600 text-white shadow-sm"
                  : "text-zinc-400 hover:text-white"
              }`}
              title="Live Room Chat"
              aria-label="Live Room Chat"
            >
              <span className="relative inline-flex">
                <MessageCircle className="h-3.5 w-3.5" />
                {unreadChat > 0 && rightTab !== "chat" && (
                  <span className="absolute -right-2 -top-2 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-500 px-1 font-mono text-[9px] font-bold leading-none text-white shadow-sm">
                    {unreadChat > 99 ? "99+" : unreadChat}
                  </span>
                )}
              </span>
              <span className="hidden sm:inline">Chat</span>
            </button>
            <button
              type="button"
              onClick={() => setRightTab("history")}
              className={`flex flex-[0.8] items-center justify-center gap-1 rounded-lg px-2 py-2 text-xs font-semibold transition sm:flex-1 ${
                rightTab === "history"
                  ? "bg-violet-600 text-white shadow-sm"
                  : "text-zinc-400 hover:text-white"
              }`}
              title="Song History"
              aria-label="Song History"
            >
              <History className="h-3.5 w-3.5" />
              <span className="hidden sm:inline lg:hidden 2xl:inline">History</span>
              <span
                className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] ${
                  rightTab === "history" ? "bg-white/20 text-white" : "bg-zinc-800 text-zinc-400"
                }`}
              >
                {snapshot.history?.length ?? 0}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setRightTab("favorites")}
              className={`flex flex-[0.7] items-center justify-center gap-1 rounded-lg px-2 py-2 text-xs font-semibold transition sm:flex-1 ${
                rightTab === "favorites"
                  ? "bg-violet-600 text-white shadow-sm"
                  : "text-zinc-400 hover:text-white"
              }`}
              title="Your favourites"
              aria-label="Your favourites"
            >
              <Heart className="h-3.5 w-3.5" />
              <span className="hidden sm:inline lg:hidden 2xl:inline">Saved</span>
            </button>
          </div>

          {rightTab === "lyrics" && nowPlaying ? (
            <LyricsPanel
              title={nowPlaying.title}
              channelName={nowPlaying.channelName}
              timeClock={playbackClockRef.current}
              variant="sidebar"
            />
          ) : rightTab === "autodj" ? (
            <section className="max-h-[calc(100dvh-205px)] space-y-2.5 overflow-y-auto rounded-2xl border border-zinc-800 bg-zinc-900/70 p-3 pr-2.5">
              <div className="flex items-center justify-between gap-2 border-b border-zinc-800/80 pb-2">
                <div>
                  <h2 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-violet-300">
                    <Bot className="h-4 w-4 text-violet-400" /> Auto-DJ Preferences
                  </h2>
                  <p className="mt-0.5 text-[11px] text-zinc-400">
                    Steers automatic queue picks &amp; search box suggestions (avoids skipped artists)
                  </p>
                </div>
                {isModerator ? (
                  <button
                    type="button"
                    onClick={() =>
                      handleUpdateSettings({
                        settings: { autoDjEnabled: !settings.autoDjEnabled },
                      })
                    }
                    className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold transition ${
                      settings.autoDjEnabled
                        ? "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40"
                        : "bg-zinc-800 text-zinc-400"
                    }`}
                  >
                    {settings.autoDjEnabled ? "Auto-DJ: On" : "Auto-DJ: Off"}
                  </button>
                ) : (
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      settings.autoDjEnabled
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "bg-zinc-800 text-zinc-400"
                    }`}
                  >
                    {settings.autoDjEnabled ? "On" : "Off"}
                  </span>
                )}
              </div>

              {isModerator ? (
                <>
                  {/* 1-Tap Mood Presets (synced with Starter Mood Playlists) */}
                  <div>
                    <div className="mb-1.5 flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-zinc-300">Quick Mood Presets</span>
                      {(autoDjLangDraft || autoDjGenreDraft || autoDjArtistsDraft) && (
                        <button
                          type="button"
                          onClick={() => {
                            setAutoDjLangDraft("");
                            setAutoDjGenreDraft("");
                            setAutoDjArtistsDraft("");
                            handleUpdateSettings({
                              settings: {
                                autoDjLanguage: "",
                                autoDjGenre: "",
                                autoDjArtists: "",
                              },
                            });
                            showVoteToast("🤖 Auto-DJ preferences cleared");
                          }}
                          className="text-[11px] font-medium text-zinc-400 hover:text-zinc-200"
                        >
                          Clear all
                        </button>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {AUTO_DJ_MOOD_CHIPS.map((preset) => {
                        const isActive =
                          autoDjLangDraft.trim().toLowerCase() ===
                            preset.autoDj.language.toLowerCase() &&
                          autoDjGenreDraft.trim().toLowerCase() ===
                            preset.autoDj.genre.toLowerCase() &&
                          autoDjArtistsDraft.trim().toLowerCase() ===
                            preset.autoDj.artists.toLowerCase();
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => {
                              setAutoDjLangDraft(preset.autoDj.language);
                              setAutoDjGenreDraft(preset.autoDj.genre);
                              setAutoDjArtistsDraft(preset.autoDj.artists);
                              handleUpdateSettings({
                                settings: {
                                  autoDjLanguage: preset.autoDj.language,
                                  autoDjGenre: preset.autoDj.genre,
                                  autoDjArtists: preset.autoDj.artists,
                                },
                              });
                              showVoteToast(`🤖 Auto-DJ set to ${preset.label}`);
                            }}
                            className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                              isActive
                                ? "border-violet-500 bg-violet-600/25 text-white"
                                : "border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-violet-500/50 hover:bg-violet-500/15 hover:text-white"
                            }`}
                          >
                            {preset.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Tag-Based Languages, Genres & Preferred Artists */}
                  <TagInput
                    label="Languages"
                    tags={parseTags(autoDjLangDraft)}
                    onChange={(next) => setAutoDjLangDraft(next.join(", "))}
                    suggestions={AUTO_DJ_LANGUAGES}
                    placeholder="Type a language & press Enter..."
                  />

                  <TagInput
                    label="Genres"
                    tags={parseTags(autoDjGenreDraft)}
                    onChange={(next) => setAutoDjGenreDraft(next.join(", "))}
                    suggestions={AUTO_DJ_GENRES}
                    placeholder="Type a genre & press Enter..."
                  />

                  <TagInput
                    label="Preferred Artists"
                    tags={parseTags(autoDjArtistsDraft)}
                    onChange={(next) => setAutoDjArtistsDraft(next.join(", "))}
                    placeholder="Type an artist & press Enter (e.g. Sabin Rai)..."
                  />

                  {/* Save & Add 2 to Queue Now */}
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        handleUpdateSettings({
                          settings: {
                            autoDjLanguage: autoDjLangDraft.trim(),
                            autoDjGenre: autoDjGenreDraft.trim(),
                            autoDjArtists: autoDjArtistsDraft.trim(),
                          },
                        });
                        setAutoDjPrefsSaved(true);
                        showVoteToast("🤖 Auto-DJ preferences saved!");
                        setTimeout(() => setAutoDjPrefsSaved(false), 2000);
                      }}
                      className="rounded-lg bg-violet-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-violet-500"
                    >
                      {autoDjPrefsSaved ? "Saved ✓" : "Save Preferences"}
                    </button>
                    <button
                      type="button"
                      disabled={triggeringAutoDj}
                      onClick={() => {
                        handleUpdateSettings({
                          settings: {
                            autoDjLanguage: autoDjLangDraft.trim(),
                            autoDjGenre: autoDjGenreDraft.trim(),
                            autoDjArtists: autoDjArtistsDraft.trim(),
                          },
                        });
                        setTimeout(() => handleTriggerAutoDj(), 150);
                      }}
                      className="flex items-center gap-1.5 rounded-lg bg-emerald-500/20 px-3.5 py-2 text-xs font-semibold text-emerald-300 ring-1 ring-emerald-500/40 transition hover:bg-emerald-500 hover:text-zinc-950 disabled:opacity-40"
                      title="Save preferences and add 2 Auto-DJ tracks to the queue immediately"
                    >
                      {triggeringAutoDj ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Bot className="h-3.5 w-3.5" />
                      )}
                      <span>Add 2 to Queue Now</span>
                    </button>
                  </div>

                  {/* Queue Buffer Trigger */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800/80 pt-2.5">
                    <span className="text-[11px] text-zinc-400">
                      Auto-fill trigger (keeps TV Up Next full):
                    </span>
                    <div className="flex rounded-lg bg-zinc-950 p-0.5 ring-1 ring-zinc-800">
                      {[
                        { value: 1, label: "When empty" },
                        { value: 2, label: "Keep 2" },
                        { value: 3, label: "Keep 3" },
                      ].map((opt) => {
                        const active = (settings.autoDjMinQueue ?? 1) === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() =>
                              handleUpdateSettings({ settings: { autoDjMinQueue: opt.value } })
                            }
                            className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
                              active
                                ? "bg-violet-600 text-white"
                                : "text-zinc-400 hover:text-white"
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </>
              ) : (
                <div className="space-y-2.5 rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3 text-xs text-zinc-300">
                  {[
                    { label: "Languages", tags: parseTags(settings.autoDjLanguage), fallback: "Any" },
                    { label: "Genres", tags: parseTags(settings.autoDjGenre), fallback: "Any" },
                    {
                      label: "Artists",
                      tags: parseTags(settings.autoDjArtists),
                      fallback: "Based on room vibe",
                    },
                  ].map((group) => (
                    <div key={group.label} className="flex flex-wrap items-center gap-1.5">
                      <span className="text-zinc-500">{group.label}:</span>
                      {group.tags.length > 0 ? (
                        group.tags.map((t) => (
                          <span
                            key={t}
                            className="rounded-full bg-violet-600/20 px-2 py-0.5 text-[11px] font-semibold text-violet-200 ring-1 ring-violet-500/30"
                          >
                            {t}
                          </span>
                        ))
                      ) : (
                        <span className="font-medium text-zinc-300">{group.fallback}</span>
                      )}
                    </div>
                  ))}
                  {snapshot.queue.length === 0 && !settings.queueLocked && (
                    <button
                      type="button"
                      onClick={handleTriggerAutoDj}
                      disabled={triggeringAutoDj}
                      className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-violet-600/20 px-3 py-1.5 text-xs font-semibold text-violet-300 ring-1 ring-violet-500/40 transition hover:bg-violet-600 hover:text-white disabled:opacity-40"
                    >
                      {triggeringAutoDj ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Bot className="h-3.5 w-3.5" />
                      )}
                      <span>Add 2 to Queue Now</span>
                    </button>
                  )}
                </div>
              )}
            </section>
          ) : rightTab === "users" ? (
            <section className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-3">
              <div className="mb-2.5 flex items-center justify-between border-b border-zinc-800/80 pb-2">
                <h2 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-emerald-400">
                  <Users className="h-3.5 w-3.5" /> Active Users ({activeUsers.length})
                </h2>
              </div>
              <ul className="max-h-[calc(100dvh-280px)] min-h-[200px] space-y-2 overflow-y-auto pr-1">
                {activeUsers.map((p) => {
                  const isSelf = p.id === snapshot.self.id;
                  return (
                    <li
                      key={p.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-800/80 bg-zinc-950/70 px-3 py-2 text-xs"
                    >
                      <div className="flex flex-wrap items-center gap-2 text-zinc-200">
                        <span className="h-2 w-2 rounded-full bg-emerald-400" />
                        <span className="font-medium">
                          {p.nickname}
                          {isSelf ? " (You)" : ""}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            p.role === "ADMIN"
                              ? "bg-violet-500/20 text-violet-300"
                              : p.role === "CO_HOST"
                                ? "bg-emerald-500/20 text-emerald-300"
                                : "bg-zinc-800 text-zinc-400"
                          }`}
                        >
                          {p.role === "ADMIN" ? "Host" : p.role === "CO_HOST" ? "Co-Host" : "Guest"}
                        </span>
                        {p.karmaScore > 0 && (
                          <span className="text-[11px] text-amber-300">★ {p.karmaScore}</span>
                        )}
                      </div>
                      {isAdmin && !isSelf && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {p.role === "CO_HOST" ? (
                            <button
                              type="button"
                              onClick={() => handleSetRole(p.id, "demote_guest")}
                              className="rounded-lg bg-zinc-800 px-2 py-1 text-[11px] font-medium text-zinc-300 hover:bg-zinc-700"
                            >
                              Remove Co-Host
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleSetRole(p.id, "promote_cohost")}
                              className="rounded-lg bg-emerald-500/20 px-2 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/30"
                            >
                              Co-Host
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleSetRole(p.id, "transfer_host")}
                            className="rounded-lg bg-violet-500/20 px-2 py-1 text-[11px] font-medium text-violet-300 hover:bg-violet-500/30"
                          >
                            Make Host
                          </button>
                          <button
                            type="button"
                            onClick={() => handleKickParticipant(p.id, p.nickname)}
                            className="flex items-center gap-1 rounded-lg bg-rose-500/15 px-2 py-1 text-[11px] font-medium text-rose-300 hover:bg-rose-500/30"
                            title={`Kick and block ${p.nickname}`}
                          >
                            <UserX className="h-3 w-3" /> Kick
                          </button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : rightTab === "chat" ? (
            <section className="flex flex-col rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4">
              <div className="mb-3 flex items-center justify-between border-b border-zinc-800/80 pb-2">
                <h2 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  <MessageCircle className="h-3.5 w-3.5 text-violet-400" /> Live Room Chat
                </h2>
                <span className="text-[11px] text-zinc-500">{onlineCount} online</span>
              </div>

              <div
                ref={chatScrollRef}
                className="mb-3 h-[320px] space-y-2.5 overflow-y-auto pr-1"
              >
                {!snapshot.chatMessages || snapshot.chatMessages.length === 0 ? (
                  <div className="flex h-full items-center justify-center text-center text-xs text-zinc-500">
                    No messages yet — drop a comment about the track!
                  </div>
                ) : (
                  snapshot.chatMessages.map((msg) => {
                    if (msg.isSystem) {
                      return (
                        <div key={msg.id} className="flex justify-center">
                          <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-zinc-800/80 bg-zinc-950/70 px-3 py-1 text-[11px] text-zinc-400">
                            <span className="break-words">{msg.text}</span>
                            <span className="shrink-0 font-mono text-[9px] text-zinc-600">
                              {new Date(msg.createdAt).toLocaleTimeString([], {
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                            </span>
                          </span>
                        </div>
                      );
                    }
                    const isMe = msg.participantId === snapshot.self.id;
                    return (
                      <div
                        key={msg.id}
                        className={`rounded-xl px-3 py-2 text-xs ${
                          isMe
                            ? "ml-6 bg-violet-600/20 text-zinc-100 ring-1 ring-violet-500/30"
                            : "mr-6 bg-zinc-950/80 text-zinc-200 ring-1 ring-zinc-800"
                        }`}
                      >
                        <div className="mb-0.5 flex items-center justify-between gap-2">
                          <span className="flex items-center gap-1.5 font-semibold text-zinc-200">
                            <span>{msg.nickname}</span>
                            {msg.role !== "GUEST" && (
                              <span className="rounded bg-violet-500/20 px-1 py-0.5 text-[9px] uppercase text-violet-300">
                                {msg.role === "ADMIN" ? "Host" : "Co-Host"}
                              </span>
                            )}
                          </span>
                          <span className="font-mono text-[10px] text-zinc-500">
                            {new Date(msg.createdAt).toLocaleTimeString([], {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </span>
                        </div>
                        <p className="break-words leading-relaxed text-zinc-200">{msg.text}</p>
                        {msg.trackTitle && (
                          <p className="mt-1 truncate text-[10px] text-zinc-500">
                            ♪ {msg.trackTitle}
                          </p>
                        )}
                      </div>
                    );
                  })
                )}
              </div>

              <form onSubmit={handleSendChat} className="flex gap-2">
                <input
                  type="text"
                  maxLength={280}
                  placeholder="Say something to the room..."
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  className="flex-1 rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 outline-none focus:border-violet-500"
                />
                <button
                  type="submit"
                  disabled={!chatInput.trim()}
                  className="flex items-center gap-1 rounded-xl bg-violet-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-violet-500 disabled:opacity-40"
                >
                  <Send className="h-3.5 w-3.5" />
                </button>
              </form>
            </section>
          ) : rightTab === "favorites" ? (
            <FavoritesPanel
              activeVideoIds={
                new Set([
                  ...snapshot.queue.map((q) => q.youtubeVideoId),
                  ...pendingQueue.map((q) => q.youtubeVideoId),
                  ...(nowPlaying ? [nowPlaying.youtubeVideoId] : []),
                ])
              }
              disabled={adding || (settings.queueLocked && !isModerator)}
              onAdd={(song) =>
                handleAddSong({
                  urlOrId: song.youtubeVideoId,
                  title: song.title,
                  channelName: song.channelName,
                  durationSec: song.durationSec,
                })
              }
              onSignIn={() => setShowAccount(true)}
            />
          ) : rightTab === "history" ? (
            <section className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-3">
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  History ({snapshot.history?.length ?? 0})
                </h2>
                {snapshot.history && snapshot.history.length > 0 && (
                  <button
                    type="button"
                    onClick={handleRequeueHistory}
                    disabled={requeuingHistory || (settings.queueLocked && !isModerator)}
                    className="flex items-center gap-1.5 rounded-lg bg-violet-600/20 px-2.5 py-1 text-[11px] font-semibold text-violet-300 ring-1 ring-violet-500/40 transition hover:bg-violet-600 hover:text-white disabled:opacity-40"
                    title="Add all songs from history back into the queue"
                  >
                    {requeuingHistory ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <ListPlus className="h-3.5 w-3.5" />
                    )}
                    <span>Add All</span>
                  </button>
                )}
              </div>
              {!snapshot.history || snapshot.history.length === 0 ? (
                <div className="rounded-xl border border-dashed border-zinc-800 p-6 text-center text-sm text-zinc-500">
                  No songs in history yet. Played, skipped, and removed tracks will appear here.
                </div>
              ) : (
                <ul className="max-h-[calc(100dvh-280px)] min-h-[200px] space-y-2 overflow-y-auto pr-1">
                  {snapshot.history.map((item) => {
                    const alreadyActive =
                      nowPlaying?.youtubeVideoId === item.youtubeVideoId ||
                      snapshot.queue.some((q) => q.youtubeVideoId === item.youtubeVideoId);
                    const badgeStyle =
                      item.status === "PLAYED"
                        ? "bg-emerald-500/15 text-emerald-300"
                        : item.status === "SKIPPED"
                          ? "bg-amber-500/15 text-amber-300"
                          : "bg-rose-500/15 text-rose-300";
                    const badgeLabel =
                      item.status === "PLAYED"
                        ? "Played"
                        : item.status === "SKIPPED"
                          ? "Skipped"
                          : "Removed";

                    return (
                      <li
                        key={`${item.id}-${item.status}`}
                        className="flex flex-col gap-2.5 rounded-xl border border-zinc-800 bg-zinc-950/60 p-3 sm:flex-row sm:items-center sm:p-2.5"
                      >
                        <div className="flex min-w-0 flex-1 items-start gap-2.5 sm:items-center">
                          <img
                            src={item.thumbnailUrl}
                            alt={item.title}
                            loading="lazy"
                            decoding="async"
                            className="h-12 w-20 shrink-0 rounded-lg object-cover opacity-80 sm:h-11 sm:w-16"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="break-words text-sm font-medium leading-snug text-zinc-200">
                              {item.title}
                            </p>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-zinc-400">
                              <span
                                className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${badgeStyle}`}
                              >
                                {badgeLabel}
                              </span>
                              <span className="break-words">
                                {item.channelName} ·{" "}
                                {item.isAutoDj ? "🤖 Auto-DJ" : item.addedByNickname} ·{" "}
                                <span
                                  className={`font-mono font-semibold ${
                                    item.netVotes > 0
                                      ? "text-emerald-400"
                                      : item.netVotes < 0
                                        ? "text-rose-400"
                                        : "text-zinc-400"
                                  }`}
                                >
                                  {item.netVotes > 0 ? `+${item.netVotes}` : item.netVotes}{" "}
                                  {Math.abs(item.netVotes) === 1 ? "vote" : "votes"}
                                </span>
                              </span>
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center justify-end border-t border-zinc-800/70 pt-2 sm:border-t-0 sm:pt-0">
                          <FavoriteButton
                            song={{
                              youtubeVideoId: item.youtubeVideoId,
                              title: item.title,
                              channelName: item.channelName,
                              durationSec: item.durationSec,
                            }}
                          />
                          <button
                            type="button"
                            onClick={() =>
                              handleAddSong({
                                urlOrId: item.youtubeVideoId,
                                title: item.title,
                                channelName: item.channelName,
                                durationSec: item.durationSec,
                              })
                            }
                            disabled={alreadyActive || adding || (settings.queueLocked && !isModerator)}
                            className="flex shrink-0 items-center gap-1.5 rounded-lg bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-violet-600 hover:text-white disabled:opacity-40 sm:px-2.5"
                            title={alreadyActive ? "Already in queue or playing" : "Re-queue this song"}
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            <span className="sm:hidden">Re-queue</span>
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          ) : (
            <section className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-3">
              {/* Pending Approval Queue (Staff see all requests; Guests see their own) */}
              {pendingQueue.length > 0 && (
                <div className="mb-3 rounded-xl border border-amber-500/35 bg-amber-500/5 p-2.5">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-300">
                      <Clock className="h-3.5 w-3.5" />
                      {isModerator
                        ? `Pending Approval (${pendingQueue.length})`
                        : `Your Pending Requests (${pendingQueue.length})`}
                    </p>
                  </div>
                  <ul className="space-y-1.5">
                    {pendingQueue.map((item) => (
                      <li
                        key={item.id}
                        className="flex flex-col gap-2 rounded-lg border border-amber-500/20 bg-zinc-950/80 p-2 sm:flex-row sm:items-center"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-2">
                          <img
                            src={item.thumbnailUrl}
                            alt={item.title}
                            loading="lazy"
                            decoding="async"
                            className="h-9 w-14 shrink-0 rounded object-cover"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-semibold text-zinc-100">
                              {item.title}
                            </p>
                            <p className="truncate text-[11px] text-zinc-400">
                              Requested by {item.addedByNickname}
                              {item.durationSec > 0 ? ` · ${formatDuration(item.durationSec)}` : ""}
                            </p>
                          </div>
                        </div>
                        {isModerator ? (
                          <div className="flex shrink-0 items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleApprovePending(item.id)}
                              className="flex items-center gap-1 rounded-lg bg-emerald-500/20 px-2.5 py-1 text-xs font-semibold text-emerald-300 ring-1 ring-emerald-500/40 transition hover:bg-emerald-500 hover:text-zinc-950"
                            >
                              <Check className="h-3.5 w-3.5" /> Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRejectPending(item.id)}
                              className="flex items-center gap-1 rounded-lg bg-rose-500/15 px-2.5 py-1 text-xs font-semibold text-rose-300 ring-1 ring-rose-500/30 transition hover:bg-rose-500 hover:text-white"
                            >
                              <X className="h-3.5 w-3.5" /> Reject
                            </button>
                          </div>
                        ) : (
                          <span className="shrink-0 self-end rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold text-amber-300 sm:self-center">
                            Waiting for Host
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="mb-2.5 flex items-center justify-between gap-2">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Up Next ({snapshot.queue.length}) —{" "}
                  {settings.fairRotation ? "Guests Take Turns" : "Highest Vote Plays #2"}
                </h2>
              </div>
              {snapshot.queue.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-zinc-800 p-6 text-center text-sm text-zinc-500">
                  <p>Queue is empty. Add a track or let Auto-DJ pick songs for you!</p>
                  <button
                    type="button"
                    onClick={handleTriggerAutoDj}
                    disabled={triggeringAutoDj || (settings.queueLocked && !isModerator)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600/20 px-3.5 py-2 text-xs font-semibold text-violet-300 ring-1 ring-violet-500/40 transition hover:bg-violet-600 hover:text-white disabled:opacity-40"
                  >
                    {triggeringAutoDj ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Finding tracks...
                      </>
                    ) : (
                      <>
                        <Bot className="h-3.5 w-3.5" /> Trigger Auto-DJ Filler
                      </>
                    )}
                  </button>
                </div>
              ) : (
                <div className="relative overflow-hidden">
                  <ul
                    ref={queueListRef}
                    onScroll={handleQueueScroll}
                    className="max-h-[calc(100dvh-280px)] min-h-[200px] space-y-2 overflow-y-auto pr-1"
                  >
                  {snapshot.queue.map((item, idx) => {
                    const myVote = item.votesByParticipant[snapshot.self.id] ?? 0;
                    return (
                      <li
                        key={item.id}
                        draggable={isModerator && snapshot.queue.length > 1}
                        onDragStart={() => setDraggedItemId(item.id)}
                        onDragOver={(e) => {
                          if (!isModerator || !draggedItemId) return;
                          e.preventDefault();
                          if (dragOverItemId !== item.id) setDragOverItemId(item.id);
                        }}
                        onDragLeave={() => {
                          if (dragOverItemId === item.id) setDragOverItemId(null);
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          handleDropReorder(item.id);
                        }}
                        onDragEnd={() => {
                          setDraggedItemId(null);
                          setDragOverItemId(null);
                        }}
                        className={`flex flex-col gap-2.5 rounded-xl border p-3 transition sm:flex-row sm:items-center sm:p-2.5 ${
                          dragOverItemId === item.id && draggedItemId !== item.id
                            ? "border-violet-500 bg-violet-500/10"
                            : draggedItemId === item.id
                              ? "border-zinc-700 bg-zinc-900/40 opacity-50"
                              : "border-zinc-800 bg-zinc-950/60"
                        }`}
                      >
                        <div className="flex min-w-0 flex-1 items-start gap-2.5 sm:items-center">
                          {isModerator && snapshot.queue.length > 1 && (
                            <span
                              className="mt-1 hidden shrink-0 cursor-grab text-zinc-600 hover:text-zinc-300 active:cursor-grabbing sm:mt-0 sm:inline-flex"
                              title="Drag to reorder"
                            >
                              <GripVertical className="h-4 w-4" />
                            </span>
                          )}
                          <span className="mt-1 w-5 shrink-0 text-center font-mono text-xs text-zinc-500 sm:mt-0">
                            #{idx + 2}
                          </span>
                          <img
                            src={item.thumbnailUrl}
                            alt={item.title}
                            loading="lazy"
                            decoding="async"
                            className="h-12 w-20 shrink-0 rounded-lg object-cover sm:h-11 sm:w-16"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className="break-words text-sm font-medium leading-snug">
                                {item.title}
                              </p>
                              {item.isPinned && (
                                <span className="shrink-0 rounded-full bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300">
                                  Pinned
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 break-words text-xs text-zinc-400">
                              {item.channelName}
                              {item.durationSec > 0 ? ` · ${formatDuration(item.durationSec)}` : ""}{" "}
                              · {item.isAutoDj ? "🤖 Auto-DJ" : item.addedByNickname}
                            </p>
                            {item.dedication && (
                              <p className="mt-1 break-words text-[11px] text-pink-300">
                                💌 &ldquo;{item.dedication}&rdquo;
                              </p>
                            )}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center justify-end gap-1.5 border-t border-zinc-800/70 pt-2 sm:gap-1 sm:border-t-0 sm:pt-0">
                          {votingMode === "TOKENS" ? (
                            <>
                              <span
                                className={`min-w-[2.5ch] text-center font-mono text-xs font-semibold ${
                                  item.netVotes > 0
                                    ? "text-emerald-400"
                                    : item.netVotes < 0
                                      ? "text-rose-400"
                                      : "text-zinc-400"
                                }`}
                              >
                                {item.netVotes > 0 ? `+${item.netVotes}` : item.netVotes}
                              </span>
                              <button
                                onClick={() => handleVote(item.id, 1)}
                                disabled={snapshot.self.tokensRemaining < 1}
                                className="rounded-lg bg-zinc-800 px-2.5 py-1.5 text-xs font-semibold text-zinc-200 transition hover:bg-violet-600 hover:text-white disabled:opacity-40 sm:px-1.5 sm:py-1"
                                title="Spend 1 Vibe Token (+1)"
                              >
                                +1
                              </button>
                              <button
                                onClick={() => handleVote(item.id, 3)}
                                disabled={snapshot.self.tokensRemaining < 3}
                                className="flex items-center gap-0.5 rounded-lg bg-amber-500/20 px-2.5 py-1.5 text-xs font-semibold text-amber-300 ring-1 ring-amber-500/40 transition hover:bg-amber-500 hover:text-zinc-950 disabled:opacity-40 sm:px-1.5 sm:py-1"
                                title="Super-Boost: Spend 3 Vibe Tokens (+3)"
                              >
                                <Zap className="h-3 w-3" /> +3
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                onClick={() => handleVote(item.id, 1)}
                                className={`rounded-lg p-2 transition sm:p-1.5 ${
                                  myVote === 1
                                    ? "bg-emerald-500/20 text-emerald-400"
                                    : "bg-zinc-800 text-zinc-400 hover:text-white"
                                }`}
                                title="Upvote"
                              >
                                <ArrowUp className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                              </button>
                              <span
                                className={`min-w-[2.5ch] text-center font-mono text-xs font-semibold ${
                                  item.netVotes > 0
                                    ? "text-emerald-400"
                                    : item.netVotes < 0
                                      ? "text-rose-400"
                                      : "text-zinc-400"
                                }`}
                              >
                                {item.netVotes > 0 ? `+${item.netVotes}` : item.netVotes}
                              </span>
                              <button
                                onClick={() => handleVote(item.id, -1)}
                                className={`rounded-lg p-2 transition sm:p-1.5 ${
                                  myVote === -1
                                    ? "bg-rose-500/20 text-rose-400"
                                    : "bg-zinc-800 text-zinc-400 hover:text-white"
                                }`}
                                title="Downvote"
                              >
                                <ArrowDown className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                              </button>
                            </>
                          )}
                          <FavoriteButton
                            song={{
                              youtubeVideoId: item.youtubeVideoId,
                              title: item.title,
                              channelName: item.channelName,
                              durationSec: item.durationSec,
                            }}
                          />
                          {isModerator && (
                            <button
                              onClick={() => handlePin(item.id)}
                              className={`rounded-lg p-2 transition sm:p-1.5 ${
                                item.isPinned
                                  ? "bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/40"
                                  : "text-zinc-500 hover:bg-zinc-800 hover:text-sky-300"
                              }`}
                              title={item.isPinned ? "Unpin song" : "Pin to #2 (Up Next)"}
                            >
                              <Pin className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                            </button>
                          )}
                          {(isModerator || item.addedByParticipantId === snapshot.self.id) && (
                            <button
                              onClick={() => handleRemove(item.id)}
                              className="rounded-lg p-2 text-zinc-500 hover:bg-zinc-800 hover:text-rose-400 sm:p-1.5"
                              title="Remove"
                            >
                              <Trash2 className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                            </button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                  </ul>

                  {/* Floating Queue Scroll-to-Top (top center) & Scroll-to-Bottom (bottom center) */}
                  {queueScrollNav.visible && queueScrollNav.canUp && (
                    <button
                      type="button"
                      onClick={() => scrollQueueTo("top")}
                      className="absolute left-1/2 top-2 z-20 flex -translate-x-1/2 items-center gap-1 rounded-full border border-violet-500/40 bg-zinc-900/95 px-3 py-1 text-[11px] font-semibold text-zinc-100 shadow-lg backdrop-blur-md transition hover:bg-violet-600 hover:text-white"
                      title="Scroll queue to top"
                      aria-label="Scroll queue to top"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                      <span>Top</span>
                    </button>
                  )}
                  {queueScrollNav.visible && queueScrollNav.canDown && (
                    <button
                      type="button"
                      onClick={() => scrollQueueTo("bottom")}
                      className="absolute bottom-2 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1 rounded-full border border-violet-500/40 bg-zinc-900/95 px-3 py-1 text-[11px] font-semibold text-zinc-100 shadow-lg backdrop-blur-md transition hover:bg-violet-600 hover:text-white"
                      title="Scroll queue to bottom"
                      aria-label="Scroll queue to bottom"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                      <span>Bottom</span>
                    </button>
                  )}
                </div>
              )}
            </section>
          )}
        </aside>
      </div>

      <FloatingReactionsOverlay items={reactions} />

      {(voteToast || notice) && (
        <div className="pointer-events-none fixed right-4 top-4 z-50 flex max-w-sm flex-col items-end gap-2">
          {voteToast && (
            <div
              className={`animate-fade-slide rounded-xl border px-4 py-2.5 text-xs font-semibold text-white shadow-2xl backdrop-blur-md ${
                voteToast.variant === "error"
                  ? "border-rose-400/60 bg-rose-600/95"
                  : "border-emerald-400/60 bg-emerald-600/95"
              }`}
            >
              {voteToast.message}
            </div>
          )}
          {notice && (
            <div className="animate-fade-slide rounded-xl border border-emerald-400/60 bg-emerald-600/95 px-4 py-2.5 text-xs font-semibold text-white shadow-2xl backdrop-blur-md">
              {notice}
            </div>
          )}
        </div>
      )}

      {showEndRoomConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          onClick={() => !endingRoom && setShowEndRoomConfirm(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-rose-500/35 bg-zinc-900 p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-rose-400">
                <Power className="h-3.5 w-3.5" /> Terminate Room
              </p>
              <button
                type="button"
                disabled={endingRoom}
                onClick={() => setShowEndRoomConfirm(false)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white disabled:opacity-40"
                aria-label="Close confirmation"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <h2 className="mt-1.5 text-lg font-bold text-white">
              End &amp; terminate &ldquo;{snapshot.room.name}&rdquo;?
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-zinc-300">
              This will <strong className="text-rose-300">permanently terminate the room</strong> for
              all connected listeners and TV screens, stop playback, and generate the final{" "}
              <strong className="text-white">Party Wrapped</strong> summary. This action cannot be
              undone.
            </p>
            <div className="mt-5 grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={endingRoom}
                onClick={() => setShowEndRoomConfirm(false)}
                className="rounded-xl bg-zinc-800 px-3 py-2.5 text-xs font-semibold text-zinc-200 transition hover:bg-zinc-700 disabled:opacity-40"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={endingRoom}
                onClick={confirmEndParty}
                className="flex items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-3 py-2.5 text-xs font-bold text-white transition hover:bg-rose-500 disabled:opacity-50"
              >
                {endingRoom ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Power className="h-3.5 w-3.5" />
                )}
                <span>Yes, Terminate</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {showStaffModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setShowStaffModal(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-zinc-800 bg-zinc-900 p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-amber-400">
                <Shield className="h-3.5 w-3.5" /> Venue Staff Login
              </p>
              <button
                type="button"
                onClick={() => setShowStaffModal(false)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white"
                aria-label="Close staff login"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <h2 className="mt-1 text-lg font-bold text-white">Enter Staff PIN</h2>
            <p className="mt-1 text-xs text-zinc-400">
              Authenticate to control playback, approve songs, or manage venue branding.
            </p>
            {staffAuthError && (
              <p className="mt-3 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                {staffAuthError}
              </p>
            )}
            <input
              type="password"
              maxLength={16}
              placeholder="Staff PIN"
              value={staffPinInput}
              onChange={(e) => setStaffPinInput(e.target.value)}
              autoFocus
              className="mt-3 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3.5 py-2.5 text-center font-mono text-base tracking-widest text-white outline-none focus:border-amber-500"
            />
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={staffAuthLoading}
                onClick={() => handleStaffAuth("ADMIN")}
                className="flex items-center justify-center gap-1.5 rounded-xl bg-amber-500 px-3 py-2.5 text-xs font-bold text-zinc-950 transition hover:bg-amber-400 disabled:opacity-40"
              >
                <Crown className="h-3.5 w-3.5" /> Claim Host
              </button>
              <button
                type="button"
                disabled={staffAuthLoading}
                onClick={() => handleStaffAuth("CO_HOST")}
                className="flex items-center justify-center gap-1.5 rounded-xl bg-zinc-800 px-3 py-2.5 text-xs font-semibold text-zinc-100 transition hover:bg-zinc-700 disabled:opacity-40"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" /> Co-Host
              </button>
            </div>
          </div>
        </div>
      )}

      {showAnalytics && canSeeAnalytics && (
        <AnalyticsModal load={loadAnalytics} onClose={closeAnalytics} />
      )}

      {showAccount && (
        <AccountModal onClose={closeAccount}>
          {(snapshot.isOwner || snapshot.canClaimOwnership) && (
            <div className="mt-4 rounded-xl border border-violet-500/30 bg-violet-500/10 p-3">
              <p className="text-xs leading-relaxed text-zinc-200">
                {snapshot.isOwner
                  ? "You own this room. Sign in on any device to manage it."
                  : "You created this room. Link it to your account to manage it from any device and stop guests from becoming Host when you leave."}
              </p>
              {snapshot.canClaimOwnership && (
                <button
                  type="button"
                  onClick={handleClaimOwnership}
                  className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-lg bg-violet-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-violet-500"
                >
                  <ShieldCheck className="h-3.5 w-3.5" /> Link room to my account
                </button>
              )}
              {snapshot.isOwner && !isAdmin && (
                <button
                  type="button"
                  onClick={handleTakeHost}
                  className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-lg bg-violet-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-violet-500"
                  title="Music will play from this device in Host Speaker mode"
                >
                  <Crown className="h-3.5 w-3.5" /> Become Host on this device
                </button>
              )}
            </div>
          )}
        </AccountModal>
      )}

      {isModerator && showVenueStudio && (
        <VenueStudioModal
          roomCode={roomCode}
          roomName={snapshot.room.name}
          settings={settings}
          hasStaffPin={Boolean(snapshot.room.hasStaffPin)}
          isAdmin={isAdmin}
          onSaveSettings={(updates) => handleUpdateSettings({ settings: updates })}
          onSetStaffPin={handleSetStaffPin}
          onClose={() => setShowVenueStudio(false)}
        />
      )}

      {showQrModal && typeof window !== "undefined" && (
        <QrInviteModal
          roomCode={roomCode}
          roomName={snapshot.room.name}
          inviteUrl={window.location.href}
          settings={settings}
          onClose={() => setShowQrModal(false)}
        />
      )}

      {wrapped && <PartyWrappedModal wrapped={wrapped} />}
    </main>
  );
}
