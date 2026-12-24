import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { auth, db } = vi.hoisted(() => ({ auth: vi.fn(), db: {
  extensionToken: { findUnique: vi.fn(), update: vi.fn() }, user: { findUnique: vi.fn() },
  etsyRadarListing: { findUnique: vi.fn() }, etsyRadarShop: { findMany: vi.fn() },
  etsyRadarMatch: { findUnique: vi.fn(), findMany: vi.fn(), upsert: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
  etsyRadarMatchItem: { deleteMany: vi.fn(), createMany: vi.fn() }, blockedBrand: { findMany: vi.fn() }, $transaction: vi.fn(),
} }));
vi.mock("@/lib/auth", () => ({ auth }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));

import { GET, POST } from "@/app/api/etsy/radar/matches/route";
import { GET as planGet, POST as collect } from "@/app/api/etsy/radar/collect/route";
import { loadMatch, matchKeySchema, matchQuery, pendingMatches, requestMatch, saveMatch } from "@/lib/etsy/radar-match";
import { CHINA_CATALOG, chinaSearchKey } from "@/lib/etsy/china-catalog";

const ctx = { params: Promise.resolve({}) };
const get = (query: string) => GET(new NextRequest(`http://localhost/api/etsy/radar/matches${query}`), ctx);
const post = (listingId: string) => POST(new NextRequest("http://localhost/api/etsy/radar/matches", { method: "POST", body: JSON.stringify({ listingId }) }), ctx);
const ext = (method: "GET" | "POST", body?: unknown) => new NextRequest("http://localhost/api/etsy/radar/collect", { method, headers: { authorization: "Bearer lean_ext_abcdefghijklmnopqrstuvwxyz" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const item = (productId: string) => ({ productId, title: "Item", imageUrl: null, price: 1, currency: "USD", soldCount: null });

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("ADMIN_EMAIL", "admin@example.com");
  auth.mockResolvedValue({ user: { id: "u", email: "admin@example.com" } });
  db.extensionToken.findUnique.mockResolvedValue({ id: "t", userId: "u", revokedAt: null });
  db.extensionToken.update.mockResolvedValue({});
  db.user.findUnique.mockResolvedValue({ role: "admin" });
});

describe("Etsy radar benzer arama", () => {
  it("builds the query from the first title segment", () => {
    expect(matchQuery("Personalized Dainty Name Necklace for Her, Gift for Mom", "x")).toBe("Dainty Name Necklace");
    expect(matchQuery("Mom's mug - ceramic", "x")).toBe("Moms mug");
    expect(matchQuery("one two three four five six seven eight", "x")).toBe("one two three four five six seven");
    expect(matchQuery("Custom Gift | Necklace", "dainty necklace")).toBe("dainty necklace");
  });
  it("rejects a non-China listing", async () => {
    db.etsyRadarListing.findUnique.mockResolvedValue({ category: "Crochet", subCategory: "Amigurumi", title: "Bear toy" });
    expect(await requestMatch("10001")).toBeNull();
    expect(db.etsyRadarMatch.upsert).not.toHaveBeenCalled();
  });
  it("keeps a pending row in its place", async () => {
    db.etsyRadarListing.findUnique.mockResolvedValue({ category: "Takı", subCategory: "Kolye", title: "Name Necklace" });
    await requestMatch("10001");
    expect(db.etsyRadarMatch.upsert.mock.calls[0][0].update).toEqual({});
    expect(db.etsyRadarMatch.updateMany.mock.calls[0][0].where.status).toEqual({ not: "pending" });
  });
  it("dedupes results, keeps old items on empty and ignores unknown ids", async () => {
    expect(await saveMatch({ type: "match", matchId: "no", items: [item("1000001")] })).toBe(0);
    expect(db.$transaction).not.toHaveBeenCalled();
    db.etsyRadarMatch.findUnique.mockResolvedValue({ id: "m" });
    expect(await saveMatch({ type: "match", matchId: "m", items: [item("1000001"), item("1000001"), item("1000002")] })).toBe(2);
    expect(db.etsyRadarMatchItem.createMany.mock.calls[0][0].data.map((x: { position: number }) => x.position)).toEqual([0, 1]);
    vi.clearAllMocks();
    db.etsyRadarMatch.findUnique.mockResolvedValue({ id: "m" });
    expect(await saveMatch({ type: "match", matchId: "m", items: [] })).toBe(0);
    expect(db.etsyRadarMatch.update.mock.calls[0][0].data.status).toBe("failed");
    expect(db.etsyRadarMatchItem.deleteMany).not.toHaveBeenCalled();
  });
  it("searches a catalog key without reading listings", async () => {
    await requestMatch("ara-cake-topper");
    expect(db.etsyRadarMatch.upsert.mock.calls[0][0].create.query).toBe("cake topper");
    expect(db.etsyRadarListing.findUnique).not.toHaveBeenCalled();
    expect((await post("ara-x-y")).status).toBe(404);
  });
  it("ranks a catalog match and marks brand risk", async () => {
    db.blockedBrand.findMany.mockResolvedValue([{ name: "Acme" }]);
    db.etsyRadarMatch.findUnique.mockResolvedValue({ id: "m", items: [
      { ...item("1000001"), title: "Acme Balon Seti", position: 0 },
      { ...item("1000002"), title: "Doğum Günü Pasta Süsü", position: 1 },
    ] });
    const match = await loadMatch("ara-cake-topper");
    expect(match?.items.map((x) => x.productId)).toEqual(["1000002", "1000001"]);
    expect(match?.items.map((x) => "risk" in x && Boolean(x.risk))).toEqual([false, true]);
  });
  it("does not read brands for a match without items", async () => {
    db.etsyRadarMatch.findUnique.mockResolvedValue({ id: "m", status: "pending", items: [] });
    await loadMatch("ara-cake-topper");
    expect(db.blockedBrand.findMany).not.toHaveBeenCalled();
  });
  it("keeps the position order of a listing match", async () => {
    db.blockedBrand.findMany.mockResolvedValue([]);
    db.etsyRadarMatch.findUnique.mockResolvedValue({ id: "m", items: [
      { ...item("1000001"), position: 0 },
      { ...item("1000002"), soldCount: 900, position: 1 },
    ] });
    const match = await loadMatch("10001");
    expect(match?.items.map((x) => x.productId)).toEqual(["1000001", "1000002"]);
    expect(db.etsyRadarMatch.findUnique.mock.calls[0][0].include.items.orderBy).toEqual({ position: "asc" });
  });
  it("keeps catalog search keys unique and valid", () => {
    const keys = CHINA_CATALOG.flatMap((category) => category.searches).map((search) => chinaSearchKey(search.query));
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys.filter((key) => !matchKeySchema.safeParse(key).success)).toEqual([]);
  });
  it("accepts a research key but finds no single match for it", async () => {
    const key = "arastir-11111111-1111-4111-8111-111111111111";
    expect(matchKeySchema.safeParse(key).success).toBe(true);
    expect(await requestMatch(key)).toBeNull();
    expect(await (await get(`?listingId=${key}`)).json()).toEqual({});
    expect(db.etsyRadarMatch.upsert).not.toHaveBeenCalled();
  });
  it("serves single searches before research rows", async () => {
    db.etsyRadarMatch.findMany.mockResolvedValueOnce([{ id: "single" }]);
    expect(await pendingMatches(["aliexpress"])).toEqual([{ id: "single" }]);
    expect(db.etsyRadarMatch.findMany).toHaveBeenCalledTimes(1);
    db.etsyRadarMatch.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: "research" }]);
    expect(await pendingMatches(["1688"])).toEqual([{ id: "research" }]);
    expect(db.etsyRadarMatch.findMany.mock.calls[1][0].where).toMatchObject({ researchId: null, source: { in: ["1688"] } });
    expect(db.etsyRadarMatch.findMany.mock.calls[2][0].where.researchId).toEqual({ not: null });
  });
  it("guards the matches route", async () => {
    expect((await get("?listingId=abc")).status).toBe(400);
    expect((await post("12")).status).toBe(400);
    expect((await post("10001")).status).toBe(404);
    auth.mockResolvedValue({ user: { id: "u", email: "other@example.com" } });
    expect((await get("?listingId=10001")).status).toBe(403);
    expect((await post("10001")).status).toBe(403);
  });
  it("rejects a foreign image and serves matches in the plan", async () => {
    const bad = { ...item("1000001"), imageUrl: "https://example.com/a.jpg" };
    expect((await collect(ext("POST", { type: "match", matchId: "m", items: [bad] }))).status).toBe(400);
    db.etsyRadarShop.findMany.mockResolvedValue([]);
    db.etsyRadarMatch.findMany.mockResolvedValue([{ id: "m", source: "aliexpress", query: "mug" }]);
    expect((await (await planGet(ext("GET"))).json()).matches).toEqual([{ id: "m", source: "aliexpress", query: "mug" }]);
  });
});
