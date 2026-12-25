import { beforeEach, describe, expect, it, vi } from "vitest";

/* eslint-disable @typescript-eslint/no-explicit-any */
const m = vi.hoisted(() => ({
  prisma: {
    etsyKeywordQuery: { findMany: vi.fn(), findFirst: vi.fn(), updateMany: vi.fn(), createMany: vi.fn() },
    etsyKeyword: { findMany: vi.fn() },
    scannerAgent: { update: vi.fn() },
  } as any,
}));
vi.mock("@/lib/prisma", () => ({ prisma: m.prisma }));

import { catalogKeywords, goodKeywords, nextKeyword, saveResult } from "@/lib/etsy/erank";

const NOW = new Date("2026-12-25T12:00:00Z");
const agent = { id: "a1", status: "active", lastError: null, countDay: "2026-12-25", todayCount: 0, quotaUsed: 0, quotaLimit: 100 } as any;

beforeEach(() => {
  vi.clearAllMocks();
  m.prisma.etsyKeywordQuery.findMany.mockResolvedValue([{ keyword: "one" }, { keyword: "two" }]);
  m.prisma.etsyKeywordQuery.findFirst.mockResolvedValue(null);
  m.prisma.etsyKeywordQuery.updateMany.mockResolvedValue({ count: 0 });
});

describe("eRank kuyruğu", () => {
  it("başkasının kaptığı kelimeyi atlar", async () => {
    m.prisma.etsyKeywordQuery.updateMany.mockImplementation(async ({ where }: any) => ({ count: where.keyword === "two" ? 1 : 0 }));
    expect(await nextKeyword(agent, false, NOW)).toEqual({ action: "search", keyword: "two" });
  });
  it("hak bittiyse ve giriş beklerken iş vermez", async () => {
    expect(await nextKeyword({ ...agent, quotaUsed: 100 }, false, NOW)).toMatchObject({ action: "wait", seconds: 43_200 });
    expect(await nextKeyword({ ...agent, lastError: "eRank girişi gerekli" }, false, NOW)).toMatchObject({ action: "wait" });
    expect(m.prisma.etsyKeywordQuery.updateMany).not.toHaveBeenCalled();
  });
  it("hak sonucu sınır bilinmese de bugünü kapatır, sınıra 0 yazmaz", async () => {
    m.prisma.etsyKeywordQuery.findFirst.mockResolvedValue({ keyword: "one", attempts: 1 });
    await saveResult({ ...agent, quotaLimit: null }, { keyword: "one", state: "quota" }, NOW);
    expect(m.prisma.scannerAgent.update.mock.calls[0][0].data).toEqual({ quotaUsed: 50, quotaLimit: null });
  });
  it("katalog kelimeleri temiz; okuma hatası boş liste", async () => {
    expect(catalogKeywords().length).toBeGreaterThan(50);
    m.prisma.etsyKeyword.findMany.mockRejectedValue(new Error("db"));
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await goodKeywords("Crochet", "Anahtarlık")).toEqual([]);
  });
});
