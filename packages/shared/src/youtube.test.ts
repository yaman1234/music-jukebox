import { describe, expect, it } from "vitest";
import {
  buildYouTubePlaylistUrl,
  extractYouTubePlaylistId,
  extractYouTubeVideoId,
  formatDuration,
  sortQueue,
} from "./youtube.js";
import type { QueueItem } from "./types.js";

function makeQueueItem(overrides: Partial<QueueItem>): QueueItem {
  return {
    id: "id-1",
    roomId: "room-1",
    youtubeVideoId: "dQw4w9WgXcQ",
    title: "Track",
    channelName: "Channel",
    thumbnailUrl: "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
    durationSec: 212,
    skipSegments: [],
    addedByParticipantId: "p-1",
    addedByNickname: "Alice",
    status: "QUEUED",
    netVotes: 0,
    votesByParticipant: {},
    addedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("extractYouTubeVideoId", () => {
  it("extracts from standard watch URLs", () => {
    expect(extractYouTubeVideoId("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(extractYouTubeVideoId("https://music.youtube.com/watch?v=dQw4w9WgXcQ&si=123")).toBe(
      "dQw4w9WgXcQ"
    );
    expect(extractYouTubeVideoId("https://m.youtube.com/watch?v=dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
  });

  it("extracts from youtu.be, shorts, embed, and raw 11-char IDs", () => {
    expect(extractYouTubeVideoId("https://youtu.be/dQw4w9WgXcQ?t=42")).toBe("dQw4w9WgXcQ");
    expect(extractYouTubeVideoId("https://www.youtube.com/shorts/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(extractYouTubeVideoId("https://www.youtube.com/embed/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(extractYouTubeVideoId("  dQw4w9WgXcQ  ")).toBe("dQw4w9WgXcQ");
  });

  it("rejects invalid URLs and non-video strings", () => {
    expect(extractYouTubeVideoId("https://example.com/watch?v=dQw4w9WgXcQ")).toBeNull();
    expect(extractYouTubeVideoId("https://www.youtube.com/playlist?list=PL1234567890")).toBeNull();
    expect(extractYouTubeVideoId("not a video")).toBeNull();
    expect(extractYouTubeVideoId("too-short")).toBeNull();
    expect(extractYouTubeVideoId("")).toBeNull();
  });
});

describe("extractYouTubePlaylistId", () => {
  it("extracts playlist IDs from playlist and watch URLs", () => {
    expect(
      extractYouTubePlaylistId("https://www.youtube.com/playlist?list=PL1234567890abcdef")
    ).toBe("PL1234567890abcdef");
    expect(
      extractYouTubePlaylistId("https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL1234567890abcdef")
    ).toBe("PL1234567890abcdef");
  });

  it("returns null for URLs without valid playlist IDs", () => {
    expect(extractYouTubePlaylistId("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBeNull();
    expect(extractYouTubePlaylistId("invalid")).toBeNull();
  });
});

describe("sortQueue", () => {
  it("sorts by highest netVotes first and earlier addedAt on ties without mutating input", () => {
    const a = makeQueueItem({ id: "a", netVotes: 1, addedAt: "2026-01-01T00:02:00.000Z" });
    const b = makeQueueItem({ id: "b", netVotes: 3, addedAt: "2026-01-01T00:05:00.000Z" });
    const c = makeQueueItem({ id: "c", netVotes: 3, addedAt: "2026-01-01T00:01:00.000Z" });
    const d = makeQueueItem({ id: "d", netVotes: -1, addedAt: "2026-01-01T00:00:00.000Z" });

    const original = [a, b, c, d];
    const sorted = sortQueue(original);

    expect(sorted.map((x) => x.id)).toEqual(["c", "b", "a", "d"]);
    expect(original.map((x) => x.id)).toEqual(["a", "b", "c", "d"]);
  });
});

describe("formatDuration", () => {
  it("formats seconds, minutes, and hours cleanly", () => {
    expect(formatDuration(0)).toBe("0:00");
    expect(formatDuration(-5)).toBe("0:00");
    expect(formatDuration(Number.NaN)).toBe("0:00");
    expect(formatDuration(5)).toBe("0:05");
    expect(formatDuration(212)).toBe("3:32");
    expect(formatDuration(3661)).toBe("1:01:01");
  });
});

describe("buildYouTubePlaylistUrl", () => {
  it("builds a deduplicated watch_videos playlist URL and returns null for empty input", () => {
    expect(buildYouTubePlaylistUrl([])).toBeNull();
    expect(buildYouTubePlaylistUrl(["invalid"])).toBeNull();
    expect(
      buildYouTubePlaylistUrl(["dQw4w9WgXcQ", "IXdNnw99-Ic", "dQw4w9WgXcQ"])
    ).toBe("https://www.youtube.com/watch_videos?video_ids=dQw4w9WgXcQ,IXdNnw99-Ic");
  });
});
