export interface RecentRoomEntry {
  code: string;
  name: string;
  role: "ADMIN" | "GUEST";
  isPersonal?: boolean;
  lastVisitedAt: string;
}

const STORAGE_KEY = "vq_recent_rooms";
const MAX_RECENT = 12;

export function getRecentRooms(): RecentRoomEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is RecentRoomEntry =>
        Boolean(item) &&
        typeof item === "object" &&
        typeof (item as RecentRoomEntry).code === "string" &&
        typeof (item as RecentRoomEntry).name === "string"
    );
  } catch {
    return [];
  }
}

export function saveRecentRoom(entry: Omit<RecentRoomEntry, "lastVisitedAt">): void {
  if (typeof window === "undefined") return;
  const code = entry.code.toUpperCase();
  const current = getRecentRooms().filter((r) => r.code !== code);
  const next: RecentRoomEntry[] = [
    {
      code,
      name: entry.name || "Untitled Party",
      role: entry.role,
      isPersonal: entry.isPersonal,
      lastVisitedAt: new Date().toISOString(),
    },
    ...current,
  ].slice(0, MAX_RECENT);

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
}

export function removeRecentRoom(code: string): RecentRoomEntry[] {
  if (typeof window === "undefined") return [];
  const upper = code.toUpperCase();
  const next = getRecentRooms().filter((r) => r.code !== upper);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
  return next;
}
