import { beforeEach, describe, expect, it, vi } from "vitest";

/* eslint-disable @typescript-eslint/no-explicit-any */
const m = vi.hoisted(() => ({
  prisma: {
    etsyRankTarget: { findMany: vi.fn(), findFirst: vi.fn(), findUnique: vi.fn(), updateMany: vi.fn(), update: vi.fn(), createMany: vi.fn() },
    etsyRankCheck: { findFirst: vi.fn(), create: vi.fn() },
    scannerAgent: { create: vi.fn(), findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    product: { updateMany: vi.fn() },
    scanRequest: { updateMany: vi.fn() },
    $transaction: vi.fn(async (x: any) => Promise.all(x)),
  } as any,
}));
vi.mock("@/lib/prisma", () => ({ prisma: m.prisma }));
vi.mock("@/lib/ops/notify", () => ({ notifyOperators: vi.fn(), notifyOwner: vi.fn() }));

import { NextRequest } from "next/server";
import { nextTasks, ResultBody, saveRankResult, titleKeywords } from "@/lib/etsy/rank";
import { createAgent, hashScannerKey, pairAgent } from "@/lib/scanner/agents";
import { POST as heartbeat } from "@/app/api/etsy-searcher/heartbeat/route";

const NOW = new Date("2026-12-25T12:00:00Z");
const agent = { id: "a1", name: "P1", role: "etsy_rank", status: "active", countDay: null, captchaAt: null } as any;
const target = { id: "t1", listingId: "111", keywords: ["one", "two"], nextKeyword: 1, lastCheckedAt: null, leasedBy: "a1" };
const result = (extra: object) => ResultBody.parse({ taskId: "t1", keyword: "two", status: "found", error: null, checkedAt: "2026-12-25T11:00:00.000Z", ...extra });
const ping = () => heartbeat(new NextRequest("https://x.test/h", { method: "POST", headers: { authorization: `Bearer lean_scan_${"a".repeat(32)}` }, body: JSON.stringify({ version: "1.8.0", running: false, nextRunAt: null, proxy: false }) }));

beforeEach(() => {
  vi.resetAllMocks();
  m.prisma.$transaction.mockImplementation(async (x: any) => Promise.all(x));
  m.prisma.scannerAgent.create.mockResolvedValue({ id: "a1" });
  m.prisma.scannerAgent.update.mockResolvedValue(agent);
  m.prisma.etsyRankTarget.findUnique.mockResolvedValue(target);
  m.prisma.etsyRankTarget.findMany.mockResolvedValue([target, { ...target, id: "t2", listingId: "222", nextKeyword: 0 }]);
});

describe("eşleştirme kodu", () => {
  it("yalnız Etsy eklentisi tek seferlik kod alır", async () => {
    expect((await createAgent({ name: "P1", role: "etsy_rank", market: "US" })).key).toMatch(/^ETSY-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect((await createAgent({ name: "S1", role: "stock", market: "US" })).key).toMatch(/^lean_scan_/);
  });
  it("kod anahtara çevrilir; kullanılmış ya da eski kod çevrilmez", async () => {
    m.prisma.scannerAgent.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValue({ count: 0 });
    m.prisma.scannerAgent.findUnique.mockResolvedValue({ id: "a1", name: "P1" });
    expect(await pairAgent("ETSY-AB2C-DE3F", NOW)).toMatchObject({ token: expect.stringMatching(/^lean_scan_/), agentId: "a1", name: "P1" });
    const { where } = m.prisma.scannerAgent.updateMany.mock.calls[0][0];
    expect(where).toMatchObject({ keyHash: hashScannerKey("ETSY-AB2C-DE3F"), role: "etsy_rank", createdAt: { gt: new Date("2026-12-24T12:00:00Z") } });
    expect(await pairAgent("ETSY-AB2C-DE3F", NOW)).toBeNull();
    expect(await pairAgent("yanlis", NOW)).toBeNull();
  });
});

describe("görev", () => {
  it("başkasının kaptığını atlar; davranış ya da çerez ayarı yollamaz", async () => {
    m.prisma.etsyRankTarget.updateMany.mockImplementation(async ({ where }: any) => ({ count: where.id === "t2" ? 1 : 0 }));
    expect(await nextTasks(agent, NOW)).toEqual({ tasks: [{ id: "t2", keyword: "one", productUrl: "https://www.etsy.com/listing/222" }], wait: { min: 60, max: 240 } });
  });
  it("doğrulama beklerken iş vermez", async () => {
    expect((await nextTasks({ ...agent, status: "resting" }, NOW)).tasks).toEqual([]);
  });
});

describe("sonuç", () => {
  it("okunamayan değer null kalır, sıradaki kelimeye geçer", async () => {
    await saveRankResult(agent, result({ rank: 4, page: 1, saleChecked: false, saleActive: null, shopSales: null, saleHoursLeft: 20.5 }), NOW);
    expect(m.prisma.etsyRankCheck.create.mock.calls[0][0].data).toMatchObject({ rank: 4, saleActive: null, shopSales: null, cartCount: null, saleHoursLeft: 20.5 });
    expect(m.prisma.etsyRankTarget.update.mock.calls[0][0].data).toMatchObject({ nextKeyword: 0, leasedBy: null });
  });
  it("aynı sonuç ikinci kez yazılmaz; silinen ürün hata vermez", async () => {
    m.prisma.etsyRankCheck.findFirst.mockResolvedValue({ id: "c1" });
    expect(await saveRankResult(agent, result({}), NOW)).toEqual({ ok: true });
    m.prisma.etsyRankTarget.findUnique.mockResolvedValue(null);
    expect(await saveRankResult(agent, result({}), NOW)).toEqual({ ok: true, ignored: true });
    expect(m.prisma.etsyRankCheck.create).not.toHaveBeenCalled();
  });
  it("doğrulama çıkınca kelime ilerlemez, eklenti dinlenir", async () => {
    await saveRankResult(agent, result({ status: "failed", error: "captcha_etsy" }), NOW);
    const data = m.prisma.etsyRankTarget.update.mock.calls[0][0].data;
    expect(data).not.toHaveProperty("nextKeyword");
    expect(data).not.toHaveProperty("lastCheckedAt");
    expect(m.prisma.scannerAgent.update.mock.calls[0][0].data.status).toBe("resting");
  });
  it("mağazanın ürünleri yalnız ilk girişte eklenir", async () => {
    const shop = { shopName: "Shop", shopListings: [{ listingId: "333", url: "x", title: "Ceramic Mug, Handmade Gift for Her" }] };
    await saveRankResult(agent, result(shop), NOW);
    expect(m.prisma.etsyRankTarget.createMany.mock.calls[0][0].data).toEqual([{ listingId: "333", title: "Ceramic Mug, Handmade Gift for Her", shopName: "Shop", keywords: ["ceramic mug handmade", "ceramic mug handmade gift for"] }]);
    m.prisma.etsyRankTarget.findFirst.mockResolvedValue({ id: "t1" });
    await saveRankResult(agent, result(shop), NOW);
    expect(m.prisma.etsyRankTarget.createMany).toHaveBeenCalledTimes(1);
    expect(titleKeywords("")).toEqual([]);
  });
});

describe("nabız", () => {
  it("Şimdi çalıştır bir kez iletilir", async () => {
    m.prisma.scannerAgent.findUnique.mockResolvedValue(agent);
    m.prisma.scannerAgent.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValue({ count: 0 });
    expect(await (await ping()).json()).toEqual({ runNow: true });
    expect(await (await ping()).json()).toEqual({ runNow: false });
  });
  it("tanınmayan anahtar 401; veritabanı hatası 401 sayılmaz (eklenti bağlantıyı silerdi)", async () => {
    m.prisma.scannerAgent.findUnique.mockResolvedValue(null);
    expect((await ping()).status).toBe(401);
    m.prisma.scannerAgent.findUnique.mockRejectedValue(new Error("db"));
    await expect(ping()).rejects.toThrow("db");
  });
});
