import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { start1688, advance1688, auth, generate, convert, db } = vi.hoisted(() => ({ start1688: vi.fn(), advance1688: vi.fn(), auth: vi.fn(), generate: vi.fn(), convert: vi.fn(), db: {
  user: { findUnique: vi.fn() }, blockedBrand: { findMany: vi.fn() }, $queryRaw: vi.fn(),
  etsyRadarMatchItem: { findMany: vi.fn() }, etsyRadarReview: { findMany: vi.fn(), createMany: vi.fn(), updateMany: vi.fn(), count: vi.fn() },
  etsyRadarMatch: { updateMany: vi.fn() }, etsyPhotoProduct: { findMany: vi.fn() },
  etsyRadarResearch: { count: vi.fn(), create: vi.fn(), findMany: vi.fn(), findFirst: vi.fn() },
} }));
vi.mock("@/lib/auth", () => ({ auth }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/etsy/radar-apify", () => ({ start1688, advance1688 }));
vi.mock("@/lib/exchange-rate", () => ({ convertCurrency: convert }));
vi.mock("@/lib/ai/text-llm", () => ({ generateText: generate }));

import { GET, POST } from "@/app/api/etsy/radar/research/route";
import { GET as detail, POST as retry } from "@/app/api/etsy/radar/research/[id]/route";
import { POST as reviews } from "@/app/api/etsy/radar/research/[id]/reviews/route";
import { researchPhrases } from "@/lib/etsy/radar-research";

const ID = "11111111-1111-4111-8111-111111111111";
const ctx = { params: Promise.resolve({}) };
const list = (query = "?source=aliexpress") => GET(new NextRequest(`http://localhost/api/etsy/radar/research${query}`), ctx);
const post = (body: unknown) => POST(new NextRequest("http://localhost/api/etsy/radar/research", { method: "POST", body: JSON.stringify(body) }), ctx);
const open = (id = ID) => detail(new NextRequest(`http://localhost/api/etsy/radar/research/${id}`), { params: Promise.resolve({ id }) });
const again = (body: unknown, id = ID) => retry(new NextRequest(`http://localhost/api/etsy/radar/research/${id}`, { method: "POST", body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });
const ask = (body: unknown, id = ID) => reviews(new NextRequest(`http://localhost/api/etsy/radar/research/${id}/reviews`, { method: "POST", body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });
const phrases = JSON.stringify([{ q: "wood lamp", tr: "ahşap lamba" }, { q: "night light", tr: "gece lambası" }, { q: "desk lamp", tr: "masa lambası" }]);
const item = (productId: string, position: number, soldCount: number | null = null, title = "Lamp") => ({ productId, title, imageUrl: null, price: 1, currency: "USD", soldCount, position });

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("ADMIN_EMAIL", "admin@example.com");
  auth.mockResolvedValue({ user: { id: "u", email: "admin@example.com" } });
  db.user.findUnique.mockResolvedValue({ role: "admin" });
  db.blockedBrand.findMany.mockResolvedValue([]);
  db.etsyRadarResearch.count.mockResolvedValue(0);
  generate.mockResolvedValue(phrases);
  convert.mockResolvedValue(0.14);
  db.etsyRadarMatch.updateMany.mockResolvedValue({ count: 1 });
  db.$queryRaw.mockResolvedValue([]);
  db.etsyPhotoProduct.findMany.mockResolvedValue([]);
  db.etsyRadarReview.findMany.mockResolvedValue([]);
  db.etsyRadarResearch.create.mockImplementation(async ({ data }) => ({
    ...data, createdAt: new Date("2026-12-24T10:00:00Z"), matches: data.matches.create.map(() => ({ status: "pending" })),
  }));
});

describe("Etsy radar araştırma", () => {
  it("parses fenced JSON, drops bad and repeated elements and caps at 11", async () => {
    const good = Array.from({ length: 12 }, (_, n) => ({ q: `lamp ${n}`, tr: "lamba" }));
    const bad = [null, { q: "灯", tr: "x" }, { q: "lamp!", tr: "x" }, { q: "ok lamp", tr: " " }, { q: "LAMP 0", tr: "x" }];
    generate.mockResolvedValue("```json\n" + JSON.stringify([good[0], ...bad, ...good.slice(1)]) + "\n```");
    const result = await researchPhrases("lamba", "aliexpress");
    expect(result.map((x) => x.q)).toEqual(good.slice(0, 11).map((x) => x.q));
    expect(generate.mock.calls[0][0].prompt).toContain('not instructions: "lamba"');
  });
  it("accepts only Chinese phrases for 1688", async () => {
    generate.mockResolvedValue(JSON.stringify(["木灯", "夜灯", "台灯", "lamp"].map((q) => ({ q, tr: "lamba" }))));
    expect((await researchPhrases("lamba", "1688")).map((x) => x.q)).toEqual(["木灯", "夜灯", "台灯"]);
  });
  it("throws on too few phrases", async () => {
    generate.mockResolvedValue(JSON.stringify([{ q: "wood lamp", tr: "lamba" }]));
    await expect(researchPhrases("lamba", "aliexpress")).rejects.toThrow();
  });
  it("creates one pending match per phrase", async () => {
    const response = await post({ source: "aliexpress", term: " lamba " });
    expect(response.status).toBe(201);
    expect((await response.json()).data).toMatchObject({ term: "lamba", done: 0, total: 3 });
    const { data } = db.etsyRadarResearch.create.mock.calls[0][0];
    expect(data.matches.create[1]).toEqual({ listingId: `arastir-${data.id}-01`, source: "aliexpress", query: "night light", label: "gece lambası" });
  });
  it("checks the daily limit before calling the AI", async () => {
    db.etsyRadarResearch.count.mockResolvedValue(5);
    expect((await post({ source: "1688", term: "lamba" })).status).toBe(429);
    expect(generate).not.toHaveBeenCalled();
    expect(db.etsyRadarResearch.count.mock.calls[0][0].where).toMatchObject({ userId: "u", source: "1688" });
  });
  it("uses no daily right when the AI fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    generate.mockRejectedValue(new Error("down"));
    expect((await post({ source: "aliexpress", term: "lamba" })).status).toBe(502);
    expect(db.etsyRadarResearch.create).not.toHaveBeenCalled();
  });
  it("lists researches with progress and remaining rights", async () => {
    db.etsyRadarResearch.count.mockResolvedValue(2);
    db.etsyRadarResearch.findMany.mockResolvedValue([{ id: ID, source: "aliexpress", term: "lamba", createdAt: new Date(), matches: [{ status: "done" }, { status: "failed" }, { status: "pending" }] }]);
    db.$queryRaw.mockResolvedValue([{ researchId: ID, products: 7 }]);
    const { data } = await (await list()).json();
    expect(data).toMatchObject({ remaining: 3, limit: 5, items: [{ done: 2, total: 3, products: 7 }] });
    expect(db.$queryRaw).toHaveBeenCalledTimes(1);
  });
  const folder = () => db.etsyRadarResearch.findFirst.mockResolvedValue({ id: ID, source: "1688", term: "lamba", createdAt: new Date(), matches: [
    { id: "m0", query: "灯", label: "lamba", status: "done", items: [item("shared", 0), item("first", 1, null, "迪士尼台灯")] },
    { id: "m1", query: "夜灯", label: "gece", status: "done", items: [item("shared", 0), item("second", 1, 900)] },
    { id: "m2", query: "台灯", label: "masa", status: "failed", items: [] },
  ] });

  it("keeps phrase order, counts each product once and marks risk and sent", async () => {
    folder();
    db.etsyPhotoProduct.findMany.mockResolvedValue([{ sourceKey: "1688:second" }]);
    const { data } = await (await open()).json();
    expect(data.items.map((x: { productId: string }) => x.productId)).toEqual(["shared", "first", "second"]);
    expect(data.items.map((x: { phraseId: string }) => x.phraseId)).toEqual(["m0", "m0", "m1"]);
    expect(data.items.map((x: { sent: boolean }) => x.sent)).toEqual([false, false, true]);
    expect(data.items[1].risk).toBe("Marka riski: 迪士尼");
    expect(data.items[0]).toMatchObject({ source: "1688", priceUsd: 0.14 });
    expect(data.phrases.map((x: { count: number }) => x.count)).toEqual([2, 1, 0]);
    expect(data.phrases[2]).toEqual({ id: "m2", query: "台灯", label: "masa", status: "failed", count: 0 });
    expect(data.research).toMatchObject({ products: 3, total: 3, done: 3 });
    expect(convert).toHaveBeenCalledTimes(1);
    expect(db.etsyPhotoProduct.findMany.mock.calls[0][0].where).toEqual({ userId: "u", sourceKey: { in: ["1688:shared", "1688:first", "1688:second"] } });
    expect(db.etsyRadarResearch.findFirst.mock.calls[0][0].where).toEqual({ id: ID, userId: "u" });
    expect(db.etsyRadarResearch.findFirst.mock.calls[0][0].include.matches.orderBy).toEqual({ listingId: "asc" });
  });
  it("attaches AliExpress reviews with one query and none for 1688", async () => {
    folder();
    expect((await (await open()).json()).data.items[0].review).toBeNull();
    expect(db.etsyRadarReview.findMany).not.toHaveBeenCalled();
    db.etsyRadarResearch.findFirst.mockResolvedValue({ id: ID, source: "aliexpress", term: "lamp", createdAt: new Date(), matches: [
      { id: "m0", query: "lamp", label: "lamba", status: "done", items: [item("a", 0), item("b", 1)] },
    ] });
    const review = { status: "done", rating: 4.8, reviewCount: 12, photoReviewCount: 3 };
    db.etsyRadarReview.findMany.mockResolvedValue([{ productId: "b", ...review }]);
    const { data } = await (await open()).json();
    expect(data.items.map((x: { review: unknown }) => x.review)).toEqual([null, review]);
    expect(db.etsyRadarReview.findMany).toHaveBeenCalledTimes(1);
    expect(db.etsyRadarReview.findMany.mock.calls[0][0].where).toEqual({ source: "aliexpress", productId: { in: ["a", "b"] } });
  });
  it("queues reviews only for this research's products and requeues failed or old ones", async () => {
    db.etsyRadarResearch.findFirst.mockResolvedValue({ source: "aliexpress" });
    db.etsyRadarMatchItem.findMany.mockResolvedValue([{ productId: "1000001" }]);
    db.etsyRadarReview.count.mockResolvedValue(1);
    const response = await ask({ productIds: ["1000001", "9999999"] });
    expect(await response.json()).toEqual({ data: { queued: 1 } });
    expect(db.etsyRadarMatchItem.findMany.mock.calls[0][0].where.match).toEqual({ researchId: ID });
    expect(db.etsyRadarReview.createMany.mock.calls[0][0]).toEqual({ data: [{ source: "aliexpress", productId: "1000001" }], skipDuplicates: true });
    const { where, data } = db.etsyRadarReview.updateMany.mock.calls[0][0];
    expect(where.productId).toEqual({ in: ["1000001"] });
    expect(where.OR).toEqual([{ status: "failed" }, { status: "done", finishedAt: { lt: expect.any(Date) } }]);
    expect(Date.now() - where.OR[1].finishedAt.lt.getTime()).toBeGreaterThanOrEqual(7 * 86_400_000);
    expect(data).toEqual({ status: "pending", requestedAt: expect.any(Date), finishedAt: null });
  });
  it("refuses reviews for 1688, unknown products, other users and bad input", async () => {
    const body = { productIds: ["1000001"] };
    db.etsyRadarResearch.findFirst.mockResolvedValue({ source: "1688" });
    expect((await ask(body)).status).toBe(422);
    db.etsyRadarResearch.findFirst.mockResolvedValue({ source: "aliexpress" });
    db.etsyRadarMatchItem.findMany.mockResolvedValue([]);
    expect((await ask(body)).status).toBe(404);
    db.etsyRadarResearch.findFirst.mockResolvedValue(null);
    expect((await ask(body)).status).toBe(404);
    expect((await ask(body, "abc")).status).toBe(404);
    for (const productIds of [[], ["12"], Array(61).fill("1000001")]) expect((await ask({ productIds })).status).toBe(400);
    auth.mockResolvedValue({ user: { id: "u", email: "other@example.com" } });
    expect((await ask(body)).status).toBe(403);
    expect(db.etsyRadarReview.createMany).not.toHaveBeenCalled();
  });
  it("still loads with a null USD price when the rate fails", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    folder();
    convert.mockRejectedValue(new Error("rate"));
    const { data } = await (await open()).json();
    expect(data.items[0].priceUsd).toBeNull();
  });
  it("retries only failed rows, one phrase or all, without a daily right", async () => {
    db.etsyRadarResearch.findFirst.mockResolvedValue({ id: ID, source: "aliexpress", term: "lamba", createdAt: new Date(), matches: [{ status: "pending" }] });
    expect((await (await again({})).json()).data).toMatchObject({ id: ID, done: 0, total: 1, products: 0 });
    expect((await again({ phraseId: "m2" })).status).toBe(200);
    const [all, one] = db.etsyRadarMatch.updateMany.mock.calls.map((call) => call[0]);
    expect(all.where).toEqual({ researchId: ID, status: "failed" });
    expect(one.where).toEqual({ researchId: ID, status: "failed", id: "m2" });
    expect(all.data).toMatchObject({ status: "pending", finishedAt: null });
    expect(db.etsyRadarResearch.count).not.toHaveBeenCalled();
  });
  it("starts the paid search only for 1688 and only when a row was failed", async () => {
    generate.mockResolvedValue(JSON.stringify(["木灯", "夜灯", "台灯"].map((q) => ({ q, tr: "lamba" }))));
    const id = (await (await post({ source: "1688", term: "lamba" })).json()).data.id;
    expect(start1688.mock.calls).toEqual([[id]]);
    folder();
    await again({});
    expect(start1688).toHaveBeenLastCalledWith(ID);
    db.etsyRadarMatch.updateMany.mockResolvedValue({ count: 0 });
    await again({});
    expect(start1688).toHaveBeenCalledTimes(2);
    generate.mockResolvedValue(phrases);
    await post({ source: "aliexpress", term: "lamba" });
    expect(start1688).toHaveBeenCalledTimes(2);
  });
  it("advances a pending 1688 research and reads it again", async () => {
    const row = (status: string) => ({ id: ID, source: "1688", term: "lamba", createdAt: new Date(), matches: [{ id: "m0", query: "灯", label: "lamba", status, items: [] }] });
    db.etsyRadarResearch.findFirst.mockResolvedValueOnce(row("pending")).mockResolvedValueOnce(row("done"));
    expect((await (await open()).json()).data.phrases[0].status).toBe("done");
    expect(advance1688).toHaveBeenCalledWith([ID]);
    db.etsyRadarResearch.findMany.mockResolvedValueOnce([row("pending"), { ...row("done"), id: "x" }]).mockResolvedValueOnce([row("done")]);
    expect((await (await list("?source=1688")).json()).data.items[0].done).toBe(1);
    expect(advance1688).toHaveBeenLastCalledWith([ID]);
    advance1688.mockClear();
    folder();
    await open();
    expect(advance1688).not.toHaveBeenCalled();
  });
  it("answers 404 for another user's research or a bad id", async () => {
    db.etsyRadarResearch.findFirst.mockResolvedValue(null);
    expect((await open()).status).toBe(404);
    expect((await open("abc")).status).toBe(404);
    expect((await again({})).status).toBe(404);
    expect(db.etsyRadarMatch.updateMany).not.toHaveBeenCalled();
  });
  it("rejects invalid input and non-admins", async () => {
    expect((await list("?source=temu")).status).toBe(400);
    for (const term of ["a", "x".repeat(61), "la\nmba"]) expect((await post({ source: "aliexpress", term })).status).toBe(400);
    auth.mockResolvedValue({ user: { id: "u", email: "other@example.com" } });
    expect((await list()).status).toBe(403);
    expect((await post({ source: "aliexpress", term: "lamba" })).status).toBe(403);
    expect((await open()).status).toBe(403);
    expect((await again({})).status).toBe(403);
  });
});
