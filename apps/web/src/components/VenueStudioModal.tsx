"use client";

import { useRef, useState } from "react";
import {
  Building2,
  Check,
  ExternalLink,
  ImagePlus,
  Link2,
  Megaphone,
  Palette,
  Plus,
  QrCode,
  Shield,
  ShieldCheck,
  Sparkles,
  Trash2,
  Tv,
  Upload,
  Wifi,
  X,
} from "lucide-react";
import type {
  RoomSettings,
  VenueAccentColor,
  VenueBannerStyle,
  VenuePromoSlide,
  VenueThemePreset,
} from "@vibequeue/shared";
import {
  ACCENT_HEX_MAP,
  VENUE_THEME_PRESETS,
  compressImageFile,
  resolvePromoSlides,
  resolveVenueTheme,
} from "@/lib/venueTheme";

interface VenueStudioModalProps {
  roomCode: string;
  roomName: string;
  settings: RoomSettings;
  hasStaffPin: boolean;
  isAdmin: boolean;
  onSaveSettings: (updates: Partial<RoomSettings>) => void;
  onSetStaffPin: (pin: string | null) => Promise<{ ok: boolean; error?: string }>;
  onClose: () => void;
}

type StudioTab = "brand" | "promos" | "guest";

export function VenueStudioModal({
  roomCode,
  roomName,
  settings,
  hasStaffPin,
  isAdmin,
  onSaveSettings,
  onSetStaffPin,
  onClose,
}: VenueStudioModalProps) {
  const [tab, setTab] = useState<StudioTab>("brand");

  // Brand & Theme drafts
  const [venueName, setVenueName] = useState(settings.venueName ?? "");
  const [venueTagline, setVenueTagline] = useState(settings.venueTagline ?? "");
  const [venueSocialHandle, setVenueSocialHandle] = useState(settings.venueSocialHandle ?? "");
  const [venueLogoUrl, setVenueLogoUrl] = useState(settings.venueLogoUrl ?? "");
  const [logoPreviewError, setLogoPreviewError] = useState(false);
  const [venueTheme, setVenueTheme] = useState<VenueThemePreset>(settings.venueTheme ?? "midnight");
  const [venueAccentColor, setVenueAccentColor] = useState<VenueAccentColor>(
    settings.venueAccentColor ?? "violet"
  );
  const [venueCustomHex, setVenueCustomHex] = useState(settings.venueCustomHex ?? "");

  // Visual Promo Slides & Animated Banner
  const [promoSlides, setPromoSlides] = useState<VenuePromoSlide[]>(() =>
    resolvePromoSlides(settings)
  );
  const [interstitialEnabled, setInterstitialEnabled] = useState(
    Boolean(settings.venueInterstitialEnabled)
  );
  const [venueBannerText, setVenueBannerText] = useState(settings.venueBannerText ?? "");
  const [venueBannerStyle, setVenueBannerStyle] = useState<VenueBannerStyle>(
    settings.venueBannerStyle ?? "marquee"
  );

  // Guest & Security
  const [venueWifiName, setVenueWifiName] = useState(settings.venueWifiName ?? "");
  const [venueWifiPassword, setVenueWifiPassword] = useState(settings.venueWifiPassword ?? "");
  const [venueMenuUrl, setVenueMenuUrl] = useState(settings.venueMenuUrl ?? "");
  const [venueReviewUrl, setVenueReviewUrl] = useState(settings.venueReviewUrl ?? "");
  const [approvalRequired, setApprovalRequired] = useState(Boolean(settings.approvalRequired));

  // Staff PIN
  const [newStaffPin, setNewStaffPin] = useState("");
  const [staffPinSaving, setStaffPinSaving] = useState(false);
  const [staffPinMsg, setStaffPinMsg] = useState<string | null>(null);

  const [uploadError, setUploadError] = useState<string | null>(null);
  const [savedToast, setSavedToast] = useState(false);

  const logoInputRef = useRef<HTMLInputElement | null>(null);

  const draftSettings: Partial<RoomSettings> = {
    venueName,
    venueTagline,
    venueSocialHandle,
    venueLogoUrl,
    venueTheme,
    venueAccentColor,
    venueCustomHex,
    venueWifiName,
    venueWifiPassword,
    venueMenuUrl,
    venueReviewUrl,
    venuePromoSlides: promoSlides,
    venueInterstitialEnabled: interstitialEnabled,
    approvalRequired,
  };

  const previewTheme = resolveVenueTheme(draftSettings);
  const activePreviewSlide = promoSlides[0];

  async function handleLogoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploadError(null);
    try {
      const dataUrl = await compressImageFile(file, 200, 200, 0.8);
      if (dataUrl.length > 68_000) {
        setUploadError("Logo image is too large even after compression. Try a simpler image.");
        return;
      }
      setVenueLogoUrl(dataUrl);
      setLogoPreviewError(false);
    } catch {
      setUploadError("Could not process logo image.");
    }
  }

  async function handleSlideImageUpload(slideId: string, file: File | undefined) {
    if (!file) return;
    setUploadError(null);
    try {
      const dataUrl = await compressImageFile(file, 440, 300, 0.72);
      if (dataUrl.length > 88_000) {
        setUploadError("Promo image is too large. Try a smaller photo.");
        return;
      }
      setPromoSlides((prev) =>
        prev.map((s) => (s.id === slideId ? { ...s, imageUrl: dataUrl } : s))
      );
    } catch {
      setUploadError("Could not process promo image.");
    }
  }

  function handleAddSlide() {
    if (promoSlides.length >= 5) return;
    setPromoSlides((prev) => [
      ...prev,
      {
        id: `slide-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: "",
        subtitle: "",
        badge: "",
      },
    ]);
  }

  function handleUpdateSlide(id: string, patch: Partial<VenuePromoSlide>) {
    setPromoSlides((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  }

  function handleRemoveSlide(id: string) {
    setPromoSlides((prev) => prev.filter((s) => s.id !== id));
  }

  function handleSaveAll() {
    const cleanSlides = promoSlides
      .map((s) => ({
        ...s,
        title: s.title.trim(),
        subtitle: s.subtitle?.trim() || undefined,
        badge: s.badge?.trim() || undefined,
        imageUrl: s.imageUrl?.trim() || undefined,
      }))
      .filter((s) => s.title.length > 0);

    onSaveSettings({
      venueName: venueName.trim(),
      venueTagline: venueTagline.trim(),
      venueSocialHandle: venueSocialHandle.trim(),
      venueLogoUrl: venueLogoUrl.trim(),
      venueTheme,
      venueAccentColor,
      venueCustomHex: venueCustomHex.trim(),
      venueWifiName: venueWifiName.trim(),
      venueWifiPassword: venueWifiPassword.trim(),
      venueMenuUrl: venueMenuUrl.trim(),
      venueReviewUrl: venueReviewUrl.trim(),
      venuePromoSlides: cleanSlides,
      venuePromoText: cleanSlides.map((s) => s.title).join(" | "),
      venueInterstitialEnabled: interstitialEnabled,
      venueBannerText: venueBannerText.trim(),
      venueBannerStyle,
      approvalRequired,
    });
    setSavedToast(true);
    setTimeout(() => setSavedToast(false), 2200);
  }

  async function handlePinSubmit(pin: string | null) {
    setStaffPinSaving(true);
    setStaffPinMsg(null);
    const res = await onSetStaffPin(pin);
    setStaffPinSaving(false);
    if (!res.ok) {
      setStaffPinMsg(res.error ?? "Failed to update Staff PIN");
    } else {
      setNewStaffPin("");
      setStaffPinMsg(
        pin ? "Staff PIN saved — Venue Ownership Lock is active." : "Staff PIN removed."
      );
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-2.5 backdrop-blur-sm sm:p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92dvh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-zinc-800 px-4 py-3 sm:px-5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-violet-500/20 text-violet-300 ring-1 ring-violet-500/30">
              <Building2 className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-white sm:text-base">Venue Branding Studio</h2>
              <p className="text-[11px] text-zinc-400">
                Customize your TV signage, customer phone screen &amp; table QR cards
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-zinc-800 hover:text-white"
            aria-label="Close Venue Studio"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body: Controls (Left) + Live Mini-TV Preview (Right on lg+) */}
        <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-[minmax(0,1.25fr)_minmax(320px,1fr)] lg:overflow-hidden">
          {/* Left Controls */}
          <div className="flex min-h-0 flex-col lg:overflow-y-auto">
            {/* Studio Section Tabs */}
            <div className="flex shrink-0 gap-1 border-b border-zinc-800 bg-zinc-950/60 px-4 py-2">
              {(
                [
                  { id: "brand", label: "Brand & Theme", icon: Palette },
                  { id: "promos", label: `Promos (${promoSlides.length})`, icon: Sparkles },
                  { id: "guest", label: "Wi-Fi, Menu & PIN", icon: Shield },
                ] as const
              ).map((t) => {
                const Icon = t.icon;
                const active = tab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTab(t.id)}
                    className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                      active
                        ? "bg-violet-600 text-white"
                        : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </div>

            {uploadError && (
              <div className="mx-4 mt-3 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                {uploadError}
              </div>
            )}

            <div className="space-y-4 p-4 sm:p-5">
              {tab === "brand" && (
                <>
                  {/* Identity Inputs */}
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    <label className="flex flex-col gap-1 text-xs text-zinc-400">
                      <span className="font-medium text-zinc-300">Venue Name</span>
                      <input
                        type="text"
                        maxLength={60}
                        placeholder="e.g. Himalayan Java"
                        value={venueName}
                        onChange={(e) => setVenueName(e.target.value)}
                        className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white outline-none focus:border-violet-500"
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-xs text-zinc-400">
                      <span className="font-medium text-zinc-300">Tagline</span>
                      <input
                        type="text"
                        maxLength={90}
                        placeholder="e.g. Specialty Coffee & Live Vibes"
                        value={venueTagline}
                        onChange={(e) => setVenueTagline(e.target.value)}
                        className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white outline-none focus:border-violet-500"
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-xs text-zinc-400 sm:col-span-2">
                      <span className="font-medium text-zinc-300">Social Handle (optional)</span>
                      <input
                        type="text"
                        maxLength={50}
                        placeholder="e.g. @himalayanjava"
                        value={venueSocialHandle}
                        onChange={(e) => setVenueSocialHandle(e.target.value)}
                        className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white outline-none focus:border-violet-500"
                      />
                    </label>
                  </div>

                  {/* Business Logo (Link URL or Direct Upload) */}
                  <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        {venueLogoUrl && !logoPreviewError ? (
                          <img
                            src={venueLogoUrl}
                            alt="Business logo preview"
                            onError={() => setLogoPreviewError(true)}
                            className="h-12 w-12 rounded-xl bg-white/10 object-contain p-1 ring-1 ring-zinc-700"
                          />
                        ) : (
                          <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-dashed border-zinc-700 bg-zinc-900 text-zinc-500">
                            <ImagePlus className="h-5 w-5" />
                          </div>
                        )}
                        <div>
                          <p className="text-xs font-semibold text-zinc-200">Business Logo</p>
                          <p className="text-[11px] text-zinc-500">
                            Paste a direct image link (PNG/JPG/SVG/WebP) or upload a file
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <input
                          ref={logoInputRef}
                          type="file"
                          accept="image/*"
                          onChange={handleLogoUpload}
                          className="hidden"
                        />
                        <button
                          type="button"
                          onClick={() => logoInputRef.current?.click()}
                          className="flex items-center gap-1.5 rounded-lg bg-zinc-800 px-3 py-1.5 text-xs font-semibold text-zinc-100 transition hover:bg-zinc-700"
                        >
                          <Upload className="h-3.5 w-3.5 text-violet-400" /> Upload
                        </button>
                        {venueLogoUrl && (
                          <button
                            type="button"
                            onClick={() => {
                              setVenueLogoUrl("");
                              setLogoPreviewError(false);
                            }}
                            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-rose-400"
                            title="Remove logo"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="relative mt-2.5">
                      <Link2 className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-zinc-500" />
                      <input
                        type="url"
                        placeholder="Paste Business Logo Link (https://yourbusiness.com/logo.png)"
                        value={venueLogoUrl.startsWith("data:") ? "" : venueLogoUrl}
                        onChange={(e) => {
                          setVenueLogoUrl(e.target.value);
                          setLogoPreviewError(false);
                        }}
                        className="w-full rounded-lg border border-zinc-800 bg-zinc-900 py-2 pl-8 pr-3 text-xs text-zinc-100 outline-none focus:border-violet-500"
                      />
                    </div>
                    {logoPreviewError && venueLogoUrl && (
                      <p className="mt-1.5 text-[11px] text-amber-400">
                        Could not preview this link — make sure it points directly to an image file
                        (.png, .jpg, .webp, .svg) or use Upload.
                      </p>
                    )}
                  </div>

                  {/* 4 Aesthetic Theme Presets */}
                  <div>
                    <p className="mb-2 text-xs font-semibold text-zinc-300">TV &amp; Print Theme</p>
                    <div className="grid grid-cols-2 gap-2">
                      {(Object.keys(VENUE_THEME_PRESETS) as VenueThemePreset[]).map((id) => {
                        const preset = VENUE_THEME_PRESETS[id];
                        const active = venueTheme === id;
                        return (
                          <button
                            key={id}
                            type="button"
                            onClick={() => setVenueTheme(id)}
                            className={`flex items-start gap-2.5 rounded-xl border p-2.5 text-left transition ${
                              active
                                ? "border-violet-500 bg-violet-500/15 ring-1 ring-violet-500/40"
                                : "border-zinc-800 bg-zinc-950/70 hover:border-zinc-700"
                            }`}
                          >
                            <span
                              className="mt-0.5 h-6 w-6 shrink-0 rounded-lg border border-white/15 shadow-inner"
                              style={{ background: preset.previewBg }}
                            />
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-white">{preset.label}</p>
                              <p className="mt-0.5 text-[10px] leading-snug text-zinc-400">
                                {preset.description}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Custom Brand Color Picker + Swatches */}
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/70 px-3.5 py-2.5">
                    <div>
                      <p className="text-xs font-semibold text-zinc-200">Brand Accent Color</p>
                      <p className="text-[10px] text-zinc-500">
                        Matches buttons, TV progress bar &amp; table QR cards
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {(Object.keys(ACCENT_HEX_MAP) as VenueAccentColor[]).map((colorKey) => {
                        const hex = ACCENT_HEX_MAP[colorKey];
                        const isSelected = !venueCustomHex && venueAccentColor === colorKey;
                        return (
                          <button
                            key={colorKey}
                            type="button"
                            onClick={() => {
                              setVenueAccentColor(colorKey);
                              setVenueCustomHex("");
                            }}
                            style={{ backgroundColor: hex }}
                            className={`h-6 w-6 rounded-full transition ${
                              isSelected
                                ? "scale-110 ring-2 ring-white ring-offset-2 ring-offset-zinc-950"
                                : "opacity-70 hover:opacity-100"
                            }`}
                            title={colorKey}
                          />
                        );
                      })}
                      <label
                        className="ml-1 flex cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] font-medium text-zinc-200 hover:border-zinc-500"
                        title="Pick any custom hex brand color"
                      >
                        <input
                          type="color"
                          value={venueCustomHex || previewTheme.brandHex}
                          onChange={(e) => setVenueCustomHex(e.target.value)}
                          className="h-4 w-4 cursor-pointer rounded border-0 bg-transparent p-0"
                        />
                        <span className="font-mono text-[10px]">
                          {venueCustomHex || "Custom"}
                        </span>
                      </label>
                    </div>
                  </div>
                </>
              )}

              {tab === "promos" && (
                <>
                  {/* Animated TV Message Banner */}
                  <div className="space-y-2.5 rounded-xl border border-zinc-800 bg-zinc-950/75 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="flex items-center gap-1.5 text-xs font-bold text-white">
                        <Megaphone className="h-3.5 w-3.5 text-amber-400" /> Animated TV Banner
                      </p>
                      <span className="text-[10px] text-zinc-500">Shown across bottom of TV</span>
                    </div>
                    <input
                      type="text"
                      maxLength={240}
                      placeholder="Custom message (e.g. 🎉 Happy Hour 5–7 PM · 2-for-1 Drinks · Scan QR to pick the next song!)"
                      value={venueBannerText}
                      onChange={(e) => setVenueBannerText(e.target.value)}
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-white outline-none focus:border-violet-500"
                    />
                    <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                      {(
                        [
                          { id: "marquee", label: "Scrolling Marquee" },
                          { id: "shimmer", label: "Shimmer Sweep" },
                          { id: "pulse", label: "Ambient Glow" },
                          { id: "neon_ticker", label: "Neon Ticker" },
                        ] as { id: VenueBannerStyle; label: string }[]
                      ).map((styleOpt) => {
                        const active = venueBannerStyle === styleOpt.id;
                        return (
                          <button
                            key={styleOpt.id}
                            type="button"
                            onClick={() => setVenueBannerStyle(styleOpt.id)}
                            className={`rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition ${
                              active
                                ? "border-violet-500 bg-violet-500/20 text-white"
                                : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                            }`}
                          >
                            {styleOpt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Between-Song Spotlight Toggle */}
                  <div className="flex items-center justify-between gap-3 rounded-xl border border-violet-500/30 bg-violet-500/10 px-3.5 py-2.5">
                    <div>
                      <p className="flex items-center gap-1.5 text-xs font-bold text-white">
                        <Tv className="h-3.5 w-3.5 text-violet-300" /> Between-Song Full-Screen
                        Spotlight (8s)
                      </p>
                      <p className="text-[11px] text-zinc-300">
                        Automatically showcases your promo card full-screen for 8 seconds whenever a
                        new song starts.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setInterstitialEnabled((v) => !v)}
                      className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold transition ${
                        interstitialEnabled
                          ? "bg-violet-500 text-white"
                          : "bg-zinc-800 text-zinc-400"
                      }`}
                    >
                      {interstitialEnabled ? "On" : "Off"}
                    </button>
                  </div>

                  {/* Promo Slide List */}
                  <div className="space-y-3">
                    {promoSlides.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-zinc-800 bg-zinc-950/50 p-6 text-center">
                        <Sparkles className="mx-auto mb-2 h-6 w-6 text-violet-400" />
                        <p className="text-xs font-semibold text-zinc-200">
                          No Promo Cards Yet
                        </p>
                        <p className="mt-1 text-[11px] text-zinc-500">
                          Add Happy Hour offers, signature drinks, or daily specials with photos &amp;
                          prices to display on your TV.
                        </p>
                      </div>
                    ) : (
                      promoSlides.map((slide, idx) => (
                        <div
                          key={slide.id}
                          className="space-y-2.5 rounded-xl border border-zinc-800 bg-zinc-950/75 p-3"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-bold uppercase tracking-wider text-violet-400">
                              Promo Card #{idx + 1}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleRemoveSlide(slide.id)}
                              className="rounded-lg p-1 text-zinc-500 hover:bg-zinc-800 hover:text-rose-400"
                              title="Remove slide"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_130px]">
                            <input
                              type="text"
                              maxLength={80}
                              placeholder="Headline (e.g. Iced Caramel Latte)"
                              value={slide.title}
                              onChange={(e) =>
                                handleUpdateSlide(slide.id, { title: e.target.value })
                              }
                              className="rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-white outline-none focus:border-violet-500"
                            />
                            <input
                              type="text"
                              maxLength={24}
                              placeholder="Badge (Rs. 280)"
                              value={slide.badge ?? ""}
                              onChange={(e) =>
                                handleUpdateSlide(slide.id, { badge: e.target.value })
                              }
                              className="rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-amber-300 outline-none focus:border-violet-500"
                            />
                          </div>

                          <input
                            type="text"
                            maxLength={120}
                            placeholder="Subtitle (e.g. Buy 1 Get 1 Free every Friday 5–7 PM)"
                            value={slide.subtitle ?? ""}
                            onChange={(e) =>
                              handleUpdateSlide(slide.id, { subtitle: e.target.value })
                            }
                            className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-200 outline-none focus:border-violet-500"
                          />

                          {/* Optional Promo Photo Upload or Link */}
                          <div className="flex flex-wrap items-center gap-2">
                            {slide.imageUrl && (
                              <img
                                src={slide.imageUrl}
                                alt={slide.title || "Promo"}
                                className="h-9 w-14 shrink-0 rounded-lg object-cover ring-1 ring-zinc-700"
                              />
                            )}
                            <input
                              type="url"
                              placeholder="Photo link (https://...) or Upload"
                              value={slide.imageUrl?.startsWith("data:") ? "" : (slide.imageUrl ?? "")}
                              onChange={(e) =>
                                handleUpdateSlide(slide.id, { imageUrl: e.target.value })
                              }
                              className="min-w-0 flex-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-[11px] text-zinc-200 outline-none focus:border-violet-500"
                            />
                            <label className="flex shrink-0 cursor-pointer items-center gap-1 rounded-lg bg-zinc-800 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-200 transition hover:bg-zinc-700">
                              <Upload className="h-3 w-3 text-violet-400" />
                              <span>Upload</span>
                              <input
                                type="file"
                                accept="image/*"
                                onChange={(e) => {
                                  handleSlideImageUpload(slide.id, e.target.files?.[0]);
                                  e.target.value = "";
                                }}
                                className="hidden"
                              />
                            </label>
                            {slide.imageUrl && (
                              <button
                                type="button"
                                onClick={() => handleUpdateSlide(slide.id, { imageUrl: "" })}
                                className="text-[11px] text-rose-400 hover:text-rose-300"
                              >
                                Clear
                              </button>
                            )}
                          </div>
                        </div>
                      ))
                    )}

                    {promoSlides.length < 5 && (
                      <button
                        type="button"
                        onClick={handleAddSlide}
                        className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-zinc-700 bg-zinc-950/60 py-2.5 text-xs font-semibold text-zinc-300 transition hover:border-violet-500 hover:text-white"
                      >
                        <Plus className="h-4 w-4 text-violet-400" /> Add Promo Card ({promoSlides.length}/5)
                      </button>
                    )}
                  </div>
                </>
              )}

              {tab === "guest" && (
                <>
                  {/* Guest Wi-Fi */}
                  <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3">
                    <p className="mb-2 flex items-center gap-1.5 text-xs font-bold text-white">
                      <Wifi className="h-3.5 w-3.5 text-violet-400" /> Free Guest Wi-Fi
                    </p>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <input
                        type="text"
                        maxLength={40}
                        placeholder="Wi-Fi Network Name"
                        value={venueWifiName}
                        onChange={(e) => setVenueWifiName(e.target.value)}
                        className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-white outline-none focus:border-violet-500"
                      />
                      <input
                        type="text"
                        maxLength={40}
                        placeholder="Wi-Fi Password"
                        value={venueWifiPassword}
                        onChange={(e) => setVenueWifiPassword(e.target.value)}
                        className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-white outline-none focus:border-violet-500"
                      />
                    </div>
                  </div>

                  {/* Menu Link & Secondary Review/Instagram QR */}
                  <div className="space-y-2.5 rounded-xl border border-zinc-800 bg-zinc-950/70 p-3">
                    <label className="flex flex-col gap-1 text-xs text-zinc-400">
                      <span className="flex items-center gap-1.5 font-semibold text-zinc-200">
                        <ExternalLink className="h-3.5 w-3.5 text-emerald-400" /> Menu / Website
                        Link (shown on customer&apos;s phone)
                      </span>
                      <input
                        type="url"
                        maxLength={300}
                        placeholder="https://yourcafe.com/menu"
                        value={venueMenuUrl}
                        onChange={(e) => setVenueMenuUrl(e.target.value)}
                        className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-white outline-none focus:border-violet-500"
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-xs text-zinc-400">
                      <span className="flex items-center gap-1.5 font-semibold text-zinc-200">
                        <QrCode className="h-3.5 w-3.5 text-amber-400" /> Google Review / Instagram
                        URL (rotates secondary QR on TV)
                      </span>
                      <input
                        type="url"
                        maxLength={300}
                        placeholder="https://instagram.com/yourcafe or Google Review link"
                        value={venueReviewUrl}
                        onChange={(e) => setVenueReviewUrl(e.target.value)}
                        className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-white outline-none focus:border-violet-500"
                      />
                    </label>
                  </div>

                  {/* Approval Queue Toggle */}
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-500/25 bg-amber-500/5 px-3.5 py-2.5">
                    <div>
                      <p className="flex items-center gap-1.5 text-xs font-bold text-amber-200">
                        <ShieldCheck className="h-3.5 w-3.5 text-amber-400" /> Staff Approval Queue
                      </p>
                      <p className="text-[11px] text-zinc-400">
                        Approve guest requests before they enter the live queue
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setApprovalRequired((v) => !v)}
                      className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold transition ${
                        approvalRequired
                          ? "bg-amber-500 text-zinc-950"
                          : "bg-zinc-800 text-zinc-400"
                      }`}
                    >
                      {approvalRequired ? "On" : "Off"}
                    </button>
                  </div>

                  {/* Staff PIN (Host only) */}
                  {isAdmin && (
                    <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3">
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 text-xs font-bold text-zinc-100">
                          <Shield className="h-3.5 w-3.5 text-amber-400" /> Staff PIN (Venue
                          Ownership Lock)
                        </span>
                        {hasStaffPin && (
                          <button
                            type="button"
                            disabled={staffPinSaving}
                            onClick={() => handlePinSubmit(null)}
                            className="text-[11px] font-semibold text-rose-400 hover:text-rose-300 disabled:opacity-40"
                          >
                            Remove PIN
                          </button>
                        )}
                      </div>
                      <p className="mb-2 text-[11px] text-zinc-400">
                        Locks Host role to staff only. Staff can authenticate from any device using
                        this PIN.
                      </p>
                      <div className="flex gap-2">
                        <input
                          type="password"
                          maxLength={16}
                          placeholder={
                            hasStaffPin
                              ? "Enter new PIN to update (4-16 chars)"
                              : "Set Staff PIN (4-16 chars)"
                          }
                          value={newStaffPin}
                          onChange={(e) => setNewStaffPin(e.target.value)}
                          className="min-w-0 flex-1 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs text-white outline-none focus:border-amber-500"
                        />
                        <button
                          type="button"
                          disabled={staffPinSaving || newStaffPin.trim().length < 4}
                          onClick={() => handlePinSubmit(newStaffPin.trim())}
                          className="shrink-0 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-zinc-950 transition hover:bg-amber-400 disabled:opacity-40"
                        >
                          {hasStaffPin ? "Update PIN" : "Set PIN"}
                        </button>
                      </div>
                      {staffPinMsg && (
                        <p className="mt-1.5 text-[11px] text-amber-300">{staffPinMsg}</p>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Right Column: Live Mini-TV Preview (Desktop) */}
          <div className="hidden flex-col justify-between border-l border-zinc-800 bg-zinc-950/90 p-5 lg:flex">
            <div>
              <p className="mb-2.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-zinc-400">
                <Tv className="h-3.5 w-3.5 text-violet-400" /> Live TV Preview
              </p>

              {/* 16:9 Miniature TV Mockup */}
              <div
                className="relative aspect-video w-full overflow-hidden rounded-2xl border border-zinc-700/80 p-3 shadow-2xl"
                style={{
                  backgroundColor: previewTheme.previewBg,
                  color: previewTheme.isLight ? "#18181b" : "#ffffff",
                }}
              >
                <div
                  className="pointer-events-none absolute -left-8 -top-8 h-28 w-28 rounded-full opacity-35 blur-2xl"
                  style={{ backgroundColor: previewTheme.brandHex }}
                />

                <div className="relative z-10 flex h-full flex-col gap-2">
                <div className="grid min-h-0 flex-1 grid-cols-[1.55fr_1fr] gap-2.5">
                  {/* Mini Left Stage */}
                  <div className="flex flex-col justify-between">
                    <div className="flex items-center justify-between text-[8px] opacity-75">
                      <span className="flex items-center gap-1 font-bold uppercase tracking-wider">
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{ backgroundColor: previewTheme.brandHex }}
                        />
                        Now Playing
                      </span>
                      <span className="font-mono">6:45 PM</span>
                    </div>

                    <div className="my-1.5 flex-1 rounded-xl bg-gradient-to-br from-zinc-700/40 to-zinc-900/60" />

                    <div>
                      <p className="truncate text-xs font-black leading-tight">
                        Blinding Lights
                      </p>
                      <p className="truncate text-[8px] opacity-65">The Weeknd · Requested by Mia</p>
                      <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-zinc-500/25">
                        <div
                          className="h-full w-2/3 rounded-full"
                          style={{ backgroundColor: previewTheme.brandHex }}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Mini Right Signage Panel */}
                  <div
                    className="flex flex-col justify-between rounded-xl border border-zinc-500/20 p-2"
                    style={{ background: previewTheme.previewPanel }}
                  >
                    <div className="flex items-center gap-1.5">
                      {venueLogoUrl && (
                        <img
                          src={venueLogoUrl}
                          alt="Logo"
                          className="h-5 w-5 shrink-0 rounded object-contain"
                        />
                      )}
                      <div className="min-w-0">
                        <p className="truncate text-[10px] font-black leading-tight">
                          {venueName.trim() || roomName}
                        </p>
                        {venueTagline.trim() && (
                          <p className="truncate text-[7px] opacity-65">{venueTagline}</p>
                        )}
                      </div>
                    </div>

                    {/* Mini Promo Card */}
                    <div
                      className="rounded-lg border p-1.5"
                      style={{
                        borderColor: `${previewTheme.brandHex}44`,
                        backgroundColor: `${previewTheme.brandHex}18`,
                      }}
                    >
                      {activePreviewSlide?.imageUrl && (
                        <img
                          src={activePreviewSlide.imageUrl}
                          alt="Promo"
                          className="mb-1 h-7 w-full rounded object-cover"
                        />
                      )}
                      <div className="flex items-center justify-between gap-1">
                        <p className="truncate text-[8px] font-bold">
                          {activePreviewSlide?.title || "Scan & Pick the Next Song"}
                        </p>
                        {activePreviewSlide?.badge && (
                          <span
                            className="shrink-0 rounded px-1 py-0.5 text-[6px] font-bold text-white"
                            style={{ backgroundColor: previewTheme.brandHex }}
                          >
                            {activePreviewSlide.badge}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Mini QR Box */}
                    <div className="flex items-center justify-between rounded-lg bg-zinc-500/15 px-1.5 py-1">
                      <div>
                        <p
                          className="text-[6px] font-extrabold uppercase tracking-wider"
                          style={{ color: previewTheme.brandHex }}
                        >
                          Scan to Join
                        </p>
                        <p className="font-mono text-[9px] font-black">{roomCode}</p>
                      </div>
                      <div className="h-6 w-6 rounded bg-white p-0.5">
                        <div className="h-full w-full bg-zinc-900/85" />
                      </div>
                    </div>

                    {venueWifiName.trim() && (
                      <p className="truncate text-center text-[7px] opacity-70">
                        Wi-Fi: <strong>{venueWifiName}</strong>
                      </p>
                    )}
                  </div>
                </div>

                {/* Mini Animated Banner Preview */}
                {venueBannerText.trim() && (
                  <div
                    className="relative shrink-0 overflow-hidden rounded-lg border px-2 py-1 text-[8px] font-bold"
                    style={{
                      borderColor: `${previewTheme.brandHex}66`,
                      backgroundColor: `${previewTheme.brandHex}22`,
                    }}
                  >
                    <p className="truncate text-center">{venueBannerText.trim()}</p>
                  </div>
                )}
                </div>
              </div>

              <div className="mt-4 space-y-1.5 rounded-xl border border-zinc-800/80 bg-zinc-900/60 p-3 text-[11px] text-zinc-400">
                <p className="font-semibold text-zinc-200">What updates live:</p>
                <p>• TV Display updates immediately without refreshing</p>
                <p>• Customer phones show your logo, brand color, menu &amp; Wi-Fi</p>
                <p>• Printable Table QR card automatically matches this theme</p>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-zinc-800 bg-zinc-950/70 px-4 py-3 sm:px-5">
          <p className="text-[11px] text-zinc-500">
            {savedToast ? (
              <span className="font-semibold text-emerald-400">
                ✓ Branding pushed live to TV &amp; guests!
              </span>
            ) : (
              "Changes go live instantly when saved."
            )}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl bg-zinc-800 px-3.5 py-2 text-xs font-semibold text-zinc-300 transition hover:bg-zinc-700"
            >
              Close
            </button>
            <button
              type="button"
              onClick={handleSaveAll}
              className="flex items-center gap-1.5 rounded-xl bg-violet-600 px-4 py-2 text-xs font-bold text-white transition hover:bg-violet-500"
            >
              {savedToast ? (
                <>
                  <Check className="h-3.5 w-3.5" /> Saved Live!
                </>
              ) : (
                <span>Save &amp; Push to TV</span>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
