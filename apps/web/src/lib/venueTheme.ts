import type { RoomSettings, VenueAccentColor, VenuePromoSlide, VenueThemePreset } from "@vibequeue/shared";

export const ACCENT_HEX_MAP: Record<VenueAccentColor, string> = {
  violet: "#8b5cf6",
  emerald: "#10b981",
  amber: "#f59e0b",
  rose: "#f43f5e",
  sky: "#0ea5e9",
};

export interface ResolvedVenueTheme {
  id: VenueThemePreset;
  label: string;
  description: string;
  isLight: boolean;
  brandHex: string;
  pageBg: string;
  overlayGradient: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  panelBg: string;
  panelBorder: string;
  cardBg: string;
  cardBorder: string;
  previewBg: string;
  previewPanel: string;
  printBg: string;
  printText: string;
  printMuted: string;
  printCardBg: string;
}

export const VENUE_THEME_PRESETS: Record<VenueThemePreset, Omit<ResolvedVenueTheme, "brandHex">> = {
  midnight: {
    id: "midnight",
    label: "Midnight Lounge",
    description: "Cinematic dark glass for lounges & bars",
    isLight: false,
    pageBg: "bg-black",
    overlayGradient: "from-black/80 via-black/60 to-black/90",
    textPrimary: "text-white",
    textSecondary: "text-white/75",
    textMuted: "text-white/50",
    panelBg: "bg-black/45",
    panelBorder: "border-white/10",
    cardBg: "bg-white/[0.05]",
    cardBorder: "border-white/[0.08]",
    previewBg: "#09090b",
    previewPanel: "rgba(0,0,0,0.55)",
    printBg: "#09090b",
    printText: "#ffffff",
    printMuted: "#a1a1aa",
    printCardBg: "#18181b",
  },
  warm_cafe: {
    id: "warm_cafe",
    label: "Warm Café",
    description: "Roasted espresso & warm cream for coffee shops",
    isLight: false,
    pageBg: "bg-[#1a120b]",
    overlayGradient: "from-[#1c120a]/88 via-[#23160d]/72 to-[#140d07]/92",
    textPrimary: "text-[#fdf6ec]",
    textSecondary: "text-[#e7d5be]",
    textMuted: "text-[#bfa88f]",
    panelBg: "bg-[#26180e]/75",
    panelBorder: "border-[#f5d0a9]/15",
    cardBg: "bg-[#fdf6ec]/[0.06]",
    cardBorder: "border-[#f5d0a9]/12",
    previewBg: "#1c120a",
    previewPanel: "rgba(38,24,14,0.82)",
    printBg: "#fdf6ec",
    printText: "#23160d",
    printMuted: "#785a40",
    printCardBg: "#f5e8d7",
  },
  daylight: {
    id: "daylight",
    label: "Daylight Minimal",
    description: "Bright frosted ivory for bakeries, salons & daytime cafés",
    isLight: true,
    pageBg: "bg-[#f8f7f4]",
    overlayGradient: "from-[#f8f7f4]/90 via-[#f8f7f4]/80 to-[#efede8]/92",
    textPrimary: "text-zinc-950",
    textSecondary: "text-zinc-700",
    textMuted: "text-zinc-500",
    panelBg: "bg-white/80",
    panelBorder: "border-zinc-900/10",
    cardBg: "bg-white/75",
    cardBorder: "border-zinc-900/10",
    previewBg: "#f8f7f4",
    previewPanel: "rgba(255,255,255,0.85)",
    printBg: "#ffffff",
    printText: "#18181b",
    printMuted: "#52525b",
    printCardBg: "#f4f4f5",
  },
  neon_club: {
    id: "neon_club",
    label: "Neon Club",
    description: "High-energy electric dark for pubs, clubs & gyms",
    isLight: false,
    pageBg: "bg-[#05030d]",
    overlayGradient: "from-[#070416]/85 via-[#09051c]/65 to-[#04020a]/92",
    textPrimary: "text-white",
    textSecondary: "text-zinc-200",
    textMuted: "text-zinc-400",
    panelBg: "bg-[#0d0724]/70",
    panelBorder: "border-white/15",
    cardBg: "bg-white/[0.06]",
    cardBorder: "border-white/15",
    previewBg: "#070416",
    previewPanel: "rgba(13,7,36,0.75)",
    printBg: "#070416",
    printText: "#ffffff",
    printMuted: "#cbd5e1",
    printCardBg: "#140c33",
  },
};

export function resolveVenueTheme(settings: Partial<RoomSettings>): ResolvedVenueTheme {
  const presetId: VenueThemePreset =
    settings.venueTheme && settings.venueTheme in VENUE_THEME_PRESETS
      ? settings.venueTheme
      : "midnight";
  const preset = VENUE_THEME_PRESETS[presetId];
  const customHex =
    settings.venueCustomHex && /^#[0-9a-fA-F]{6}$/.test(settings.venueCustomHex)
      ? settings.venueCustomHex
      : null;
  const fallbackHex = ACCENT_HEX_MAP[settings.venueAccentColor ?? "violet"] ?? ACCENT_HEX_MAP.violet;
  const brandHex = customHex ?? (presetId === "warm_cafe" && !settings.venueAccentColor ? "#d97706" : fallbackHex);

  return {
    ...preset,
    brandHex,
  };
}

/**
 * Normalizes structured venuePromoSlides + legacy pipe-separated venuePromoText into one slide list.
 */
export function resolvePromoSlides(settings: Partial<RoomSettings>): VenuePromoSlide[] {
  if (settings.venuePromoSlides && settings.venuePromoSlides.length > 0) {
    return settings.venuePromoSlides.filter((s) => s.title.trim().length > 0);
  }
  const legacy = (settings.venuePromoText ?? "")
    .split("|")
    .map((s) => s.trim())
    .filter(Boolean);
  return legacy.map((title, idx) => ({
    id: `legacy-${idx}`,
    title,
  }));
}

/**
 * Compresses a user-selected image File in the browser using HTML5 Canvas into a compact data URL
 * so venues can upload logos & promo photos with zero external storage setup.
 */
export function compressImageFile(
  file: File,
  maxWidth: number,
  maxHeight: number,
  quality = 0.78
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read image file"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Invalid image file"));
      img.onload = () => {
        let { width, height } = img;
        const ratio = Math.min(maxWidth / width, maxHeight / height, 1);
        width = Math.max(1, Math.round(width * ratio));
        height = Math.max(1, Math.round(height * ratio));

        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Canvas not supported"));
          return;
        }
        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        // Try WebP first (supports transparency + tiny size), fall back to JPEG
        let dataUrl = canvas.toDataURL("image/webp", quality);
        if (!dataUrl.startsWith("data:image/webp")) {
          dataUrl = canvas.toDataURL("image/jpeg", quality);
        }
        resolve(dataUrl);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
