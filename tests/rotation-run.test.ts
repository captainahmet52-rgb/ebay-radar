import { beforeEach, describe, expect, it, vi } from "vitest";

const { listingFindUnique, listingUpdate, listingAggregate, eventCreate, endListing, fetchWatchCount } = vi.hoisted(() => ({
  listingFindUnique: vi.fn(),
  listingUpdate: vi.fn(),
  listingAggregate: vi.fn(),
  eventCreate: vi.fn(),
  endListing: vi.fn(),
  fetchWatchCount: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    listing: { findUnique: listingFindUnique, update: listingUpdate, aggregate: listingAggregate },
    listingEvent: { create: eventCreate },
  },
}));
vi.mock("@/lib/ebay/inventory", () => ({ endListing }));
vi.mock("@/lib/listing-health/title-revise", () => ({ fetchWatchCount }));

import { loadRotationCapacity, runRotation } from "@/lib/listing-health/rotation-run";

const NOW = new Date("2026-12-12T05:00:00Z");
const account = { id: "acc1", marketplace: "EBAY_US", rotationPerDay: 2, sellingLimitQty: 2000, sellingLimitAmount: null, shieldMode: "normal" };
/** `n` aktif ilan, ortalama fiyat `avg`. */
const store = (n: number, avg: number | null = 50) =>
  listingAggregate.mockResolvedValue({ _count: { _all: n }, _avg: { currentPrice: avg } });
const cands = [
  { id: "l1", createdAt: new Date("2026-10-01") },
  { id: "l2", createdAt: new Date("2026-10-02") },
  { id: "l3", createdAt: new Date("2026-10-03") },
];

function row(id: string, over: Record<string, unknown> = {}) {
  return {
    id, userId: "u1", productId: `p-${id}`, ebayAccountId: "acc1", ebayListingId: `1000000000${id.slice(1)}`,
    ebaySku: `EBAY-${id}`, ebayOfferId: `o-${id}`, status: "active", sales30d: 0, impressions30d: 3,
    createdAt: new Date("2026-10-01"), product: { asin: `B0${id}` }, ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  store(900);
  fetchWatchCount.mockResolvedValue(0);
  endListing.mockResolvedValue(undefined);
  listingFindUnique.mockImplementation(({ where }: { where: { id: string } }) => Promise.resolve(row(where.id)));
});

describe("runRotation", () => {
  it("kapalıysa hiçbir şey yapmaz", async () => {
    const r = await runRotation({ ...account, rotationPerDay: 0 }, cands, NOW);
    expect(r.ended).toBe(0);
    expect(endListing).not.toHaveBeenCalled();
  });

  it("Kalkan paused ise rotasyon yapmaz", async () => {
    const r = await runRotation({ ...account, shieldMode: "paused" }, cands, NOW);
    expect(r.ended).toBe(0);
    expect(r.message).toContain("Kalkan");
    expect(endListing).not.toHaveBeenCalled();
  });

  it("günlük hedef kadar, en eskiden başlayarak kapatır ve olay yazar", async () => {
    const r = await runRotation(account, [...cands].reverse(), NOW);
    expect(r.ended).toBe(2);
    expect(endListing.mock.calls.map((c) => c[1])).toEqual(["EBAY-l1", "EBAY-l2"]);
    expect(listingUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "l1" },
        data: expect.objectContaining({ status: "ended", endedReason: "rotation", endedAt: NOW }),
      })
    );
    expect(eventCreate).toHaveBeenCalledTimes(2);
    expect(eventCreate.mock.calls[0][0].data.type).toBe("rotated");
  });

  it("aktif ilan sayısı tabana yakınsa yalnız fazlalık kadar kapatır", async () => {
    store(501); // 2000 adet = 1000 ilan → taban 500 → 1 fazla
    const r = await runRotation(account, cands, NOW);
    expect(r.ended).toBe(1);
  });

  it("taban altına inmemek için hiç kapatmaz", async () => {
    store(500);
    const r = await runRotation(account, cands, NOW);
    expect(r.ended).toBe(0);
    expect(endListing).not.toHaveBeenCalled();
  });

  it("tutar limiti önce doluyorsa taban ona göre: 50.000$ / (50$ × 2 adet) = 500 ilan → 250", async () => {
    const acc = { ...account, sellingLimitQty: 5000, sellingLimitAmount: 50000 };
    store(251);
    expect(await loadRotationCapacity(acc)).toEqual({ activeCount: 251, limitListings: 500 });
    expect((await runRotation(acc, cands, NOW)).ended).toBe(1);
    store(250);
    expect((await runRotation(acc, cands, NOW)).ended).toBe(0);
  });

  it("limit okunmadıysa ya da ilan yoksa kapasite uydurmaz", async () => {
    store(0, null);
    expect((await loadRotationCapacity({ ...account, sellingLimitQty: null, sellingLimitAmount: 700 })).limitListings).toBeNull();
  });

  it("izleyicisi olan ilanı atlar, sıradakini kapatır", async () => {
    fetchWatchCount.mockImplementation((_a: string, _m: string, itemId: string) =>
      Promise.resolve(itemId.endsWith("1") ? 5 : 0)
    );
    const r = await runRotation({ ...account, rotationPerDay: 1 }, cands, NOW);
    expect(r.ended).toBe(1);
    expect(r.skippedWatchers).toBe(1);
    expect(endListing.mock.calls[0][1]).toBe("EBAY-l2");
  });

  it("aday arada satılmışsa (sales30d>0) veya artık aktif değilse dokunmaz", async () => {
    listingFindUnique.mockImplementation(({ where }: { where: { id: string } }) =>
      Promise.resolve(
        where.id === "l1" ? row("l1", { sales30d: 2 }) : where.id === "l2" ? row("l2", { status: "paused" }) : row(where.id)
      )
    );
    const r = await runRotation({ ...account, rotationPerDay: 1 }, cands, NOW);
    expect(r.ended).toBe(1);
    expect(endListing.mock.calls[0][1]).toBe("EBAY-l3");
  });

  it("eBay kapatma hatasında DB'yi ended yapmaz ve devam eder", async () => {
    endListing.mockRejectedValueOnce(new Error("eBay 500"));
    const r = await runRotation({ ...account, rotationPerDay: 1 }, cands, NOW);
    expect(r.failed).toBe(1);
    expect(r.ended).toBe(1);
    expect(listingUpdate).not.toHaveBeenCalledWith(expect.objectContaining({ where: { id: "l1" }, data: expect.objectContaining({ status: "ended" }) }));
  });

  it("izleyici okunamazsa (null) güvenli tarafta davranır: kapatır ama izleyiciyi yazmaz", async () => {
    fetchWatchCount.mockResolvedValue(null);
    const r = await runRotation({ ...account, rotationPerDay: 1 }, cands, NOW);
    expect(r.ended).toBe(1);
  });
});
