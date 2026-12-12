import { beforeEach, describe, expect, it, vi } from "vitest";

const { listingFindUnique, listingUpdate, listingCount, eventCreate, endListing, fetchWatchCount } = vi.hoisted(() => ({
  listingFindUnique: vi.fn(),
  listingUpdate: vi.fn(),
  listingCount: vi.fn(),
  eventCreate: vi.fn(),
  endListing: vi.fn(),
  fetchWatchCount: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    listing: { findUnique: listingFindUnique, update: listingUpdate, count: listingCount },
    listingEvent: { create: eventCreate },
  },
}));
vi.mock("@/lib/ebay/inventory", () => ({ endListing }));
vi.mock("@/lib/listing-health/title-revise", () => ({ fetchWatchCount }));

import { runRotation } from "@/lib/listing-health/rotation-run";

const NOW = new Date("2026-12-12T05:00:00Z");
const account = { id: "acc1", marketplace: "EBAY_US", rotationPerDay: 2, sellingLimitQty: 1000, shieldMode: "normal" };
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
  listingCount.mockResolvedValue(900);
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
    listingCount.mockResolvedValue(501); // taban 500 → 1 fazla
    const r = await runRotation(account, cands, NOW);
    expect(r.ended).toBe(1);
  });

  it("taban altına inmemek için hiç kapatmaz", async () => {
    listingCount.mockResolvedValue(500);
    const r = await runRotation(account, cands, NOW);
    expect(r.ended).toBe(0);
    expect(endListing).not.toHaveBeenCalled();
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
