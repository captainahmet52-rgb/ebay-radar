import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  findMany: vi.fn(),
  findUnique: vi.fn(),
  update: vi.fn(),
  eventCount: vi.fn(),
  eventCreate: vi.fn(),
  queueAdd: vi.fn(),
  generate: vi.fn(),
  reviseInv: vi.fn(),
  convert: vi.fn(),
  user: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    listing: { findMany: m.findMany, findUnique: m.findUnique, update: m.update },
    listingEvent: { count: m.eventCount, create: m.eventCreate },
    user: { findUnique: m.user },
  },
}));
vi.mock("@/lib/queues", () => ({ updateListingQueue: { add: m.queueAdd } }));
vi.mock("@/lib/repricer", async (orig) => ({ ...(await orig<typeof import("@/lib/repricer")>()), convertSourceToEbayCurrency: m.convert }));
vi.mock("@/lib/amazon-details", () => ({ ensureAmazonDetails: vi.fn().mockResolvedValue({ brand: "Acme" }) }));
vi.mock("@/lib/ebay/vero", () => ({ checkVero: vi.fn().mockResolvedValue({ blocked: false }) }));
vi.mock("@/lib/ebay/taxonomy", () => ({ getAspectsForCategory: vi.fn().mockResolvedValue([]) }));
vi.mock("@/lib/ebay/listing-copy", () => ({
  generateEbayCopy: m.generate,
  isEbayCopyConfigured: () => true,
  languageFor: () => "en",
}));
vi.mock("@/lib/listing-health/title-revise", () => ({
  fetchOfferCategoryId: vi.fn().mockResolvedValue("123"),
  reviseInventoryCopy: m.reviseInv,
  reviseLegacyTitle: vi.fn(),
}));

import { runDoctor } from "@/lib/listing-health/doctor-run";

const NOW = new Date("2026-12-12T05:00:00Z");
const account = { id: "acc1", marketplace: "EBAY_US", rotationPerDay: 2, rotationMinAgeDays: 15 };
const budget = () => ({ globalSeoToday: 0, globalCap: 200 });

function scan(id: string, over: Record<string, unknown> = {}) {
  return {
    id, createdAt: new Date("2026-10-01"), impressions30d: 5, views30d: 0, sales30d: 0, ctrPct: null,
    watchCount: null, doctorRound: 0, doctorAt: null, isLegacy: false, variationGroupId: null, ...over,
  };
}

const fullListing = {
  id: "l1", userId: "u1", ebayAccountId: "acc1", productId: "p1", ebaySku: "EBAY-X", ebayOfferId: "o1",
  ebayListingId: "100000000001", impressions30d: 5, currentPrice: 40, currentQty: 2, ebaySite: "EBAY_US", marginPct: null,
  user: {}, product: { asin: "B0X", title: "Some Amazon title for the product", amazonPrice: 20, amazonMarket: "US", ebayFeeRate: 0.136, floorPrice: null },
};

beforeEach(() => {
  vi.clearAllMocks();
  m.eventCount.mockResolvedValue(0);
  m.findMany.mockResolvedValueOnce([]).mockResolvedValue([]);
  m.convert.mockResolvedValue(20);
  m.generate.mockResolvedValue({ title: "Great Wireless Headphones With Noise Cancelling", description: "<p>x</p>", aspects: { Color: ["Black"] } });
  m.reviseInv.mockResolvedValue("Old title");
  m.findUnique.mockResolvedValue(fullListing);
  m.user.mockResolvedValue({ ebayStripBrand: false, ebayPhotosInDescription: false });
});

describe("runDoctor", () => {
  it("ilan ayarları: kapalıyken çağrı aynı; açıkken marka silinir ve eldeki görseller açıklamaya girer", async () => {
    m.generate.mockResolvedValue({ title: "Acme Wireless Headphones Noise Cancelling", description: "<div><p>Acme sound</p></div>", aspects: {} });
    m.findMany.mockReset().mockResolvedValueOnce([scan("l1")]).mockResolvedValue([]);
    await runDoctor(account, budget(), NOW);
    expect(m.reviseInv.mock.calls[0]).toHaveLength(3);
    expect(m.reviseInv.mock.calls[0][2].title).toContain("Acme");

    m.reviseInv.mockClear();
    m.user.mockResolvedValue({ ebayStripBrand: true, ebayPhotosInDescription: true });
    m.findMany.mockReset().mockResolvedValueOnce([scan("l1")]).mockResolvedValue([]);
    await runDoctor(account, budget(), NOW);
    const [, , copy, finish] = m.reviseInv.mock.calls[0];
    const out = finish(copy, ["https://i.ebayimg.com/1.jpg"]);
    expect(out.title).toBe("Wireless Headphones Noise Cancelling");
    expect(out.description).toContain("<p>sound</p><img ");
  });

  it("yalnız aktif, satışsız, ≥7 günlük, soğumasını bitirmiş ilanları tarar (pending_approval dışarıda)", async () => {
    await runDoctor(account, budget(), NOW);
    const where = m.findMany.mock.calls[0][0].where;
    expect(where.status).toBe("active");
    expect(where.sales30d).toBe(0);
    expect(where.ebayAccountId).toBe("acc1");
    expect(where.createdAt.lte.getTime()).toBe(NOW.getTime() - 7 * 86_400_000);
    expect(where.OR).toHaveLength(2);
  });

  it("düşük gösterimli ilanı yeniden yazar, olayı gösterim sayısıyla kaydeder", async () => {
    m.findMany.mockReset().mockResolvedValueOnce([scan("l1")]);
    const s = await runDoctor(account, budget(), NOW);
    expect(s.seo).toBe(1);
    expect(m.reviseInv).toHaveBeenCalledOnce();
    const title = m.reviseInv.mock.calls[0][2].title as string;
    expect(title.length).toBeLessThanOrEqual(80);
    const ev = m.eventCreate.mock.calls[0][0].data;
    expect(ev.type).toBe("doctor_seo");
    expect(ev.oldValue).toBe(5);
    expect(m.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ doctorAction: "seo_title", doctorRound: 1 }) })
    );
  });

  it("mağaza günlük SEO kotası (20) dolduysa AI çağrılmaz", async () => {
    m.eventCount.mockImplementation(({ where }: { where: { type: string } }) =>
      Promise.resolve(where.type === "doctor_seo" ? 20 : 0)
    );
    m.findMany.mockReset().mockResolvedValueOnce([scan("l1")]);
    const s = await runDoctor(account, budget(), NOW);
    expect(m.generate).not.toHaveBeenCalled();
    expect(s.seo).toBe(0);
    expect(s.waitingForQuota).toBe(1);
  });

  it("global AI tavanı dolduysa AI çağrılmaz", async () => {
    m.findMany.mockReset().mockResolvedValueOnce([scan("l1")]);
    const s = await runDoctor(account, { globalSeoToday: 200, globalCap: 200 }, NOW);
    expect(m.generate).not.toHaveBeenCalled();
    expect(s.waitingForQuota).toBe(1);
  });

  it("fiyat dürtmesi: marjı yazar, kuyruğa tutarı ekler, doctor_price olayı yazar", async () => {
    m.findMany.mockReset().mockResolvedValueOnce([scan("l1", { impressions30d: 400, views30d: 1, ctrPct: 0.2 })]);
    const s = await runDoctor(account, budget(), NOW);
    expect(s.price).toBe(1);
    expect(m.queueAdd).toHaveBeenCalledWith("update-listing", { listingId: "l1", price: 38.8, qty: 2 }, expect.any(Object));
    expect(m.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ doctorAction: "price_nudge", marginPct: expect.any(Number) }) })
    );
    const ev = m.eventCreate.mock.calls[0][0].data;
    expect(ev).toMatchObject({ type: "doctor_price", oldValue: 40, newValue: 38.8 });
  });

  it("taban fiyat çiğneniyorsa fiyat DEĞİŞMEZ, 'none' işaretlenir ve rotasyon adayı olur", async () => {
    m.findUnique.mockResolvedValue({ ...fullListing, product: { ...fullListing.product, floorPrice: 39.5 } });
    m.findMany.mockReset().mockResolvedValueOnce([scan("l1", { impressions30d: 400, views30d: 1, ctrPct: 0.2 })]);
    const s = await runDoctor(account, budget(), NOW);
    expect(m.queueAdd).not.toHaveBeenCalled();
    expect(s.blocked).toBe(1);
    expect(m.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ doctorAction: "none", doctorRound: 2 }) })
    );
    expect(s.candidates.map((c) => c.id)).toEqual(["l1"]);
  });

  it("2 tedaviyi bitirmiş ilan rotasyon adayı olur; legacy ve varyasyon üyesi olmaz", async () => {
    m.findMany.mockReset().mockResolvedValueOnce([
      scan("a", { doctorRound: 2, createdAt: new Date("2026-09-01") }),
      scan("b", { doctorRound: 2, isLegacy: true }),
      scan("c", { doctorRound: 2, variationGroupId: "g1" }),
    ]);
    const s = await runDoctor(account, budget(), NOW);
    expect(s.candidates.map((c) => c.id)).toEqual(["a"]);
  });

  it("SEO başarısız olursa tur sayısı artmaz, soğuma yazılır", async () => {
    m.reviseInv.mockRejectedValue(new Error("eBay 400"));
    m.findMany.mockReset().mockResolvedValueOnce([scan("l1")]);
    const s = await runDoctor(account, budget(), NOW);
    expect(s.failed).toBe(1);
    expect(m.update).toHaveBeenCalledWith({ where: { id: "l1" }, data: { doctorAt: NOW } });
    expect(m.update).not.toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ doctorRound: expect.anything() }) })
    );
  });
});
