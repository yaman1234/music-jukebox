"use client";

import { useState } from "react";
import { Check, Copy, X } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";

interface QrInviteModalProps {
  roomCode: string;
  roomName: string;
  inviteUrl: string;
  onClose: () => void;
}

export function QrInviteModal({ roomCode, roomName, inviteUrl, onClose }: QrInviteModalProps) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard errors
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="relative max-h-[90dvh] w-full max-w-sm overflow-y-auto rounded-2xl border border-zinc-800 bg-zinc-900 p-5 text-center shadow-2xl sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white"
          aria-label="Close modal"
        >
          <X className="h-4 w-4" />
        </button>

        <p className="text-xs font-semibold uppercase tracking-wider text-violet-400">
          Scan to Join
        </p>
        <h2 className="mt-1 text-lg font-bold">{roomName}</h2>

        <div className="mx-auto my-5 inline-block rounded-2xl bg-white p-4">
          <QRCodeSVG value={inviteUrl} size={196} level="M" />
        </div>

        <p className="font-mono text-xl font-bold tracking-widest text-violet-300">{roomCode}</p>
        <p className="mt-1 truncate text-xs text-zinc-500">{inviteUrl}</p>

        <button
          type="button"
          onClick={handleCopy}
          className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-violet-500"
        >
          {copied ? (
            <>
              <Check className="h-4 w-4" /> Link Copied!
            </>
          ) : (
            <>
              <Copy className="h-4 w-4" /> Copy Invite Link
            </>
          )}
        </button>
      </div>
    </div>
  );
}
