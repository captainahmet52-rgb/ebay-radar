import { beforeEach, describe, expect, it, vi } from "vitest";

const listingFindMany = vi.fn();
const listingUpdateMany = vi.fn();
const listingGroupBy = vi.fn();
const accountFindMany = vi.fn();
const eventCreateMany = vi.fn();
const addBulk = vi.fn();

vi.mock("@/lib/prisma", () => ({
  prisma: {
    listing: {
      findMany: (...a: unknown[]) => listingFindMany(...a),
      updateMany: (...a: unknown[]) => listingUpdateMany(...a),
      groupBy: (...a: unknown[]) => listingGroupBy(...a),
    },
    ebayAccount: { findMany: (...a: unknown[]) => accountFindMany(...a) },
    listingEvent: { createMany: (...a: unknown[]) => eventCreateMany(...a) },
  },
}));
vi.mock("@/lib/queues", () => ({ pollProductQueue: { addBulk: (...a: unknown[]) => addBulk(...a) } }));

import { approveListings, rejectListings } from "@/lib/ebay/upload-approval";

const pending = (id: string, accountId = "acc1") => ({ id, productId: `p-${id}`, ebayAccountId: accountId });
const account = (over: Record<string, unknown> = {}) => ({
  id: "acc1",
  isActive: true,
  shieldMode: "normal",
  sellingLimitQty: null,
  sellingLimitAmount: null,
  ...over,
});

beforeEach(() => {
  for (const m of [listingFindMany, listingUpdateMany, listingGroupBy, accountFindMany, eventCreateMany, addBulk]) m.mockReset();
  listingGroupBy.mockResolvedValue([]);
  eventCreateMany.mockResolvedValue({ count: 0 });
  addBulk.mockResolvedValue([]);
});

describe("approveListings", () => {
  it("onaylananları aktife alır, yayın hattına atar ve approved olayı yazar", async () => {
    listingFindMany.mockResolvedValueOnce([pending("l1"), pending("l2")]);
    accountFindMany.mockResolvedValueOnce([account()]);
    listingUpdateMany.mockResolvedValueOnce({ count: 2 });

    const r = await approveListings("u1", ["l1", "l2"]);

    expect(r).toEqual({ approved: 2, blocked: [] });
    expect(listingUpdateMany.mock.calls[0][0].data).toEqual({ status: "active", publishStage: "pending_publish" });
    // karşılaştır-ve-ayarla: yalnız hâlâ bekleyenler güncellenir
    expect(listingUpdateMany.mock.calls[0][0].where.status).toBe("pending_approval");
    expect(addBulk).toHaveBeenCalledTimes(1);
    expect(addBulk.mock.calls[0][0]).toHaveLength(2);
    expect(addBulk.mock.calls[0][0][0].name).toBe("poll-product");
    const events = eventCreateMany.mock.calls[0][0].data;
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({ type: "approved", userId: "u1", listingId: "l1", ebayAccountId: "acc1" });
  });

  it("eBay limit odası yetmeyenleri bekletir ve sebebini raporlar", async () => {
    listingFindMany.mockResolvedValueOnce([pending("l1"), pending("l2"), pending("l3")]);
    // limit 200 adet = 100 ilan → oda 90; aktif 89 → 1 ilan sığar
    accountFindMany.mockResolvedValueOnce([account({ sellingLimitQty: 200 })]);
    listingGroupBy.mockResolvedValueOnce([{ ebayAccountId: "acc1", _count: { _all: 89 }, _sum: { currentQty: 178 }, _avg: { currentPrice: null } }]);
    listingUpdateMany.mockResolvedValueOnce({ count: 1 });

    const r = await approveListings("u1", ["l1", "l2", "l3"]);

    expect(r.approved).toBe(1);
    expect(r.blocked).toEqual([{ reason: "eBay satış limiti odası yetmedi", count: 2 }]);
    expect(addBulk.mock.calls[0][0]).toHaveLength(1);
  });

  it("Hesap Kalkanı paused ise hiçbir ilan onaylanmaz", async () => {
    listingFindMany.mockResolvedValueOnce([pending("l1")]);
    accountFindMany.mockResolvedValueOnce([account({ shieldMode: "paused" })]);
    const r = await approveListings("u1", ["l1"]);
    expect(r.approved).toBe(0);
    expect(r.blocked[0].reason).toContain("Hesap Kalkanı");
    expect(listingUpdateMany).not.toHaveBeenCalled();
    expect(addBulk).not.toHaveBeenCalled();
  });

  it("eBay aylık limit duraklaması sürerken onaylanmaz, tarih geçince normal", async () => {
    listingFindMany.mockResolvedValueOnce([pending("l1")]);
    accountFindMany.mockResolvedValueOnce([account({ limitPausedUntil: new Date(Date.now() + 86_400_000) })]);
    const r = await approveListings("u1", ["l1"]);
    expect(r.approved).toBe(0);
    expect(r.blocked[0].reason).toMatch(/^eBay aylık satış tutarı limiti doldu, .+ tarihinde devam eder$/);
    expect(listingUpdateMany).not.toHaveBeenCalled();

    listingFindMany.mockResolvedValueOnce([pending("l1")]);
    accountFindMany.mockResolvedValueOnce([account({ limitPausedUntil: new Date(Date.now() - 1000) })]);
    listingUpdateMany.mockResolvedValue({ count: 1 });
    expect((await approveListings("u1", ["l1"])).approved).toBe(1);
  });

  it("pasif mağazadaki ilanlar onaylanmaz", async () => {
    listingFindMany.mockResolvedValueOnce([pending("l1")]);
    accountFindMany.mockResolvedValueOnce([account({ isActive: false })]);
    const r = await approveListings("u1", ["l1"]);
    expect(r).toEqual({ approved: 0, blocked: [{ reason: "Mağaza pasif", count: 1 }] });
  });

  it("200'den fazla veya boş istekte hata fırlatır", async () => {
    await expect(approveListings("u1", [])).rejects.toThrow();
    await expect(approveListings("u1", Array.from({ length: 201 }, (_, i) => `l${i}`))).rejects.toThrow();
  });

  it("başkasının ilanı (sahiplik) sorguda elenir: bekleyen yoksa hiçbir şey yapılmaz", async () => {
    listingFindMany.mockResolvedValueOnce([]);
    const r = await approveListings("u1", ["foreign"]);
    expect(r.approved).toBe(0);
    expect(listingFindMany.mock.calls[0][0].where.userId).toBe("u1");
    expect(listingUpdateMany).not.toHaveBeenCalled();
  });
});

describe("rejectListings", () => {
  it("ilanı ended/rejected yapar ve rejected olayı yazar", async () => {
    listingFindMany.mockResolvedValueOnce([pending("l1"), pending("l2")]);
    listingUpdateMany.mockResolvedValueOnce({ count: 2 });

    const r = await rejectListings("u1", ["l1", "l2"]);

    expect(r).toEqual({ rejected: 2 });
    const upd = listingUpdateMany.mock.calls[0][0];
    expect(upd.data).toMatchObject({ status: "ended", endedReason: "rejected" });
    expect(upd.data.endedAt).toBeInstanceOf(Date);
    expect(upd.where.status).toBe("pending_approval");
    expect(eventCreateMany.mock.calls[0][0].data[0]).toMatchObject({ type: "rejected", listingId: "l1" });
    expect(addBulk).not.toHaveBeenCalled();
  });
});
