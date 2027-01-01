import { describe, expect, it } from "vitest";
import type { QueueItem } from "@vibequeue/shared";
import { AccountService, MemoryAccountRepository } from "./accounts.js";
import { buildVenueAnalytics } from "./analytics.js";

const song = (id: string) => ({
  youtubeVideoId: id,
  title: `Song ${id}`,
  channelName: "Artist",
  durationSec: 180,
  addedAt: "2026-01-01T00:00:00.000Z",
});

describe("AccountService", () => {
  const create = () => new AccountService(new MemoryAccountRepository());
  const credentials = { email: "me@example.com", password: "long enough" };

  it("signs up, signs in, and ends the session on sign-out", async () => {
    const accounts = create();
    const created = await accounts.signUp(credentials);
    if ("error" in created) throw new Error(created.error);
    expect(created.account).not.toHaveProperty("passwordHash");
    expect(await accounts.signUp(credentials)).toMatchObject({ status: 409 });

    const session = await accounts.signIn({ ...credentials, email: " ME@example.com " });
    if ("error" in session) throw new Error(session.error);
    expect((await accounts.resolve(session.token))?.email).toBe("me@example.com");
    await accounts.signOut(session.token);
    expect(await accounts.resolve(session.token)).toBeNull();
  });

  it("rejects malformed input and limits password guessing, even in parallel", async () => {
    const accounts = create();
    expect(await accounts.signUp({ email: 5, password: {} })).toMatchObject({ status: 400 });
    expect(await accounts.signUp({ ...credentials, password: "short" })).toMatchObject({
      status: 400,
    });
    await accounts.signUp(credentials);
    const guesses = await Promise.all(
      Array.from({ length: 12 }, () => accounts.signIn({ ...credentials, password: "wrong" }))
    );
    expect(guesses.filter((g) => "error" in g && g.status === 401)).toHaveLength(10);
    expect(await accounts.signIn(credentials)).toMatchObject({ status: 429 });
  });

  it("merges favourites from devices and drops malformed ones", async () => {
    const accounts = create();
    await accounts.syncFavorites("a", [song("aaaaaaaaaaa"), song("bbbbbbbbbbb")], []);
    const list = await accounts.syncFavorites(
      "a",
      [song("ccccccccccc"), { youtubeVideoId: "nope" }, null, { title: 4 }],
      ["aaaaaaaaaaa", 7]
    );
    expect(list.map((s) => s.youtubeVideoId).sort()).toEqual(["bbbbbbbbbbb", "ccccccccccc"]);
    expect(await accounts.syncFavorites("b", [], [])).toEqual([]);
  });
});

describe("buildVenueAnalytics", () => {
  const nowMs = Date.parse("2026-06-15T12:00:00.000Z");
  const track = (id: string, status: QueueItem["status"], playedAt: string) =>
    ({ ...song(id), status, playedAt, netVotes: 0 }) as QueueItem;

  it("reports peak hour in the venue's time zone, skip rates and top songs", () => {
    const result = buildVenueAnalytics({
      nowMs,
      rangeDays: 7,
      timeZone: "Asia/Kathmandu", // UTC+5:45
      visitTimesMs: [
        "2026-06-14T12:30:00.000Z", // 18:15
        "2026-06-13T12:45:00.000Z", // 18:30
        "2026-06-14T03:00:00.000Z", // 08:45
        "2026-05-01T03:00:00.000Z", // outside the range
      ].map((t) => Date.parse(t)),
      tracks: [
        track("aaaaaaaaaaa", "PLAYED", "2026-06-14T12:00:00.000Z"),
        track("aaaaaaaaaaa", "PLAYED", "2026-06-13T12:00:00.000Z"),
        track("bbbbbbbbbbb", "SKIPPED", "2026-06-14T12:10:00.000Z"),
        track("bbbbbbbbbbb", "PLAYED", "2026-06-14T12:20:00.000Z"),
        track("ccccccccccc", "REMOVED", "2026-06-14T12:20:00.000Z"),
        track("ddddddddddd", "PLAYED", "2026-05-01T12:20:00.000Z"),
      ],
    });
    expect(result).toMatchObject({ plays: 4, skips: 1, visits: 3, uniqueSongs: 2, peakHour: 18 });
    expect(result.topSongs.map((s) => s.youtubeVideoId)).toEqual(["aaaaaaaaaaa", "bbbbbbbbbbb"]);
    expect(result.mostSkipped.map((s) => s.youtubeVideoId)).toEqual(["bbbbbbbbbbb"]);
  });

  it("handles no data and an unknown time zone", () => {
    const result = buildVenueAnalytics({
      nowMs,
      rangeDays: 30,
      timeZone: "Not/AZone",
      visitTimesMs: [],
      tracks: [],
    });
    expect(result).toMatchObject({ plays: 0, peakHour: null, topSongs: [] });
  });
});
