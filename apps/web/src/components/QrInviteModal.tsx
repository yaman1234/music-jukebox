"use client";

import { useRef, useState } from "react";
import { Check, Copy, Printer, Wifi, X } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import type { RoomSettings } from "@vibequeue/shared";
import { resolveVenueTheme } from "@/lib/venueTheme";

interface QrInviteModalProps {
  roomCode: string;
  roomName: string;
  inviteUrl: string;
  settings?: Partial<RoomSettings>;
  onClose: () => void;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function QrInviteModal({
  roomCode,
  roomName,
  inviteUrl,
  settings = {},
  onClose,
}: QrInviteModalProps) {
  const [copied, setCopied] = useState(false);
  const qrContainerRef = useRef<HTMLDivElement | null>(null);

  const theme = resolveVenueTheme(settings);
  const displayTitle = settings.venueName?.trim() || roomName;
  const venueTagline = settings.venueTagline?.trim() || "";
  const venueLogoUrl = settings.venueLogoUrl?.trim() || "";
  const venueWifiName = settings.venueWifiName?.trim() || "";
  const venueWifiPassword = settings.venueWifiPassword?.trim() || "";
  const venueSocialHandle = settings.venueSocialHandle?.trim() || "";

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard errors
    }
  }

  function handlePrintTableQr() {
    const svgHtml = qrContainerRef.current?.innerHTML ?? "";
    const printWin = window.open("", "_blank", "width=540,height=780");
    if (!printWin) return;

    const safeTitle = escapeHtml(displayTitle);
    const safeTagline = venueTagline ? escapeHtml(venueTagline) : "";
    const safeCode = escapeHtml(roomCode);
    const safeUrl = escapeHtml(inviteUrl);
    const safeLogo = venueLogoUrl ? escapeHtml(venueLogoUrl) : "";
    const safeWifiName = venueWifiName ? escapeHtml(venueWifiName) : "";
    const safeWifiPass = venueWifiPassword ? escapeHtml(venueWifiPassword) : "";
    const safeHandle = venueSocialHandle ? escapeHtml(venueSocialHandle) : "";

    printWin.document.write(`<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>Table Tent QR — ${safeTitle}</title>
    <style>
      * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
      body {
        margin: 0;
        padding: 32px 20px;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        background: #e4e4e7;
        display: flex;
        justify-content: center;
      }
      .card {
        width: 400px;
        background: ${theme.printBg};
        color: ${theme.printText};
        border: 3px solid ${theme.brandHex};
        border-radius: 28px;
        overflow: hidden;
        text-align: center;
        box-shadow: 0 20px 50px rgba(0,0,0,0.18);
      }
      .accent-bar {
        height: 10px;
        background: ${theme.brandHex};
      }
      .inner {
        padding: 28px 28px 24px;
      }
      .logo {
        max-height: 60px;
        max-width: 180px;
        object-fit: contain;
        margin: 0 auto 12px;
        display: block;
        border-radius: 12px;
      }
      .eyebrow {
        font-size: 11px;
        font-weight: 800;
        letter-spacing: 0.2em;
        text-transform: uppercase;
        color: ${theme.brandHex};
        margin: 0;
      }
      h1 {
        font-size: 28px;
        font-weight: 900;
        margin: 6px 0 4px;
        line-height: 1.15;
      }
      .tagline {
        font-size: 13px;
        color: ${theme.printMuted};
        margin: 0 0 18px;
      }
      .qr {
        display: inline-block;
        padding: 16px;
        border-radius: 20px;
        background: #ffffff;
        box-shadow: 0 8px 24px rgba(0,0,0,0.14);
      }
      .qr svg {
        width: 210px;
        height: 210px;
        display: block;
      }
      .cta {
        margin: 16px 0 4px;
        font-size: 12px;
        font-weight: 800;
        letter-spacing: 0.14em;
        text-transform: uppercase;
        color: ${theme.brandHex};
      }
      .code {
        margin: 0 0 4px;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 28px;
        font-weight: 900;
        letter-spacing: 0.18em;
      }
      .sub {
        font-size: 12px;
        color: ${theme.printMuted};
        margin: 0;
      }
      .wifi {
        margin-top: 20px;
        padding: 14px 16px;
        border-radius: 16px;
        background: ${theme.printCardBg};
        border: 1px solid ${theme.brandHex}44;
        font-size: 13px;
      }
      .wifi-label {
        font-size: 10px;
        font-weight: 800;
        letter-spacing: 0.16em;
        text-transform: uppercase;
        color: ${theme.brandHex};
        margin: 0 0 6px;
      }
      .wifi-row {
        display: flex;
        justify-content: space-between;
        gap: 12px;
        font-size: 13px;
      }
      .footer {
        margin-top: 20px;
        padding-top: 14px;
        border-top: 1px dashed ${theme.printMuted}55;
        font-size: 11px;
        color: ${theme.printMuted};
      }
      .handle {
        font-weight: 700;
        color: ${theme.brandHex};
        margin-bottom: 4px;
        font-size: 12px;
      }
      @media print {
        body { background: #ffffff; padding: 12px; }
        .card { box-shadow: none; }
      }
    </style>
  </head>
  <body>
    <div class="card">
      <div class="accent-bar"></div>
      <div class="inner">
        ${safeLogo ? `<img class="logo" src="${safeLogo}" alt="${safeTitle}" />` : ""}
        <p class="eyebrow">Control the Music</p>
        <h1>${safeTitle}</h1>
        <p class="tagline">${safeTagline || "Scan to request &amp; vote on the next song — no app needed!"}</p>
        <div class="qr">${svgHtml}</div>
        <p class="cta">Scan to Pick the Next Song</p>
        <p class="code">${safeCode}</p>
        <p class="sub">${safeUrl}</p>
        ${
          safeWifiName
            ? `<div class="wifi">
                <p class="wifi-label">Free Guest Wi-Fi</p>
                <div class="wifi-row">
                  <span>Network: <strong>${safeWifiName}</strong></span>
                  ${safeWifiPass ? `<span>Pass: <strong>${safeWifiPass}</strong></span>` : ""}
                </div>
              </div>`
            : ""
        }
        <div class="footer">
          ${safeHandle ? `<div class="handle">${safeHandle}</div>` : ""}
          Powered by <strong>SongSangai</strong> · Listen Together
        </div>
      </div>
    </div>
    <script>
      window.onload = function () {
        setTimeout(function () { window.print(); }, 250);
      };
    </script>
  </body>
</html>`);
    printWin.document.close();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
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

        <p
          className="text-xs font-semibold uppercase tracking-wider"
          style={{ color: theme.brandHex }}
        >
          Scan to Join
        </p>
        <h2 className="mt-1 text-lg font-bold">{displayTitle}</h2>
        {venueTagline && <p className="mt-0.5 text-xs text-zinc-400">{venueTagline}</p>}

        <div ref={qrContainerRef} className="mx-auto my-5 inline-block rounded-2xl bg-white p-4">
          <QRCodeSVG value={inviteUrl} size={196} level="M" />
        </div>

        <p
          className="font-mono text-xl font-bold tracking-widest"
          style={{ color: theme.brandHex }}
        >
          {roomCode}
        </p>
        <p className="mt-1 truncate text-xs text-zinc-500">{inviteUrl}</p>

        {venueWifiName && (
          <div className="mt-3 flex items-center justify-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950/70 px-3 py-2 text-xs text-zinc-300">
            <Wifi className="h-3.5 w-3.5 shrink-0" style={{ color: theme.brandHex }} />
            <span className="font-semibold text-white">{venueWifiName}</span>
            {venueWifiPassword && (
              <>
                <span className="text-zinc-600">·</span>
                <span className="font-mono text-zinc-400">{venueWifiPassword}</span>
              </>
            )}
          </div>
        )}

        <div className="mt-4 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleCopy}
            className="flex items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-xs font-semibold text-white transition hover:opacity-90 sm:text-sm"
            style={{ backgroundColor: theme.brandHex }}
          >
            {copied ? (
              <>
                <Check className="h-4 w-4" /> Copied!
              </>
            ) : (
              <>
                <Copy className="h-4 w-4" /> Copy Link
              </>
            )}
          </button>
          <button
            type="button"
            onClick={handlePrintTableQr}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-800 px-3 py-2.5 text-xs font-semibold text-zinc-100 transition hover:bg-zinc-700 sm:text-sm"
            title="Print a themed table tent QR card for customers"
          >
            <Printer className="h-4 w-4" style={{ color: theme.brandHex }} /> Print Table QR
          </button>
        </div>
      </div>
    </div>
  );
}
