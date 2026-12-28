import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  findFirst: vi.fn(), findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn(), get: vi.fn(),
  requeue: vi.fn(), getDelayed: vi.fn(), promote: vi.fn(), tier: vi.fn(), start: vi.fn(), consumed: new Set<string>(),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    ebayAccount: { findFirst: m.findFirst, findUnique: m.findUnique, update: m.update, updateMany: m.updateMany },
    listing: { count: vi.fn().mockResolvedValue(0), aggregate: vi.fn().mockResolvedValue({ _count: { _all: 0 }, _sum: { currentQty: null }, _avg: { currentPrice: null } }) },
  },
}));
vi.mock("@/lib/api-helpers", () => ({
  requireAuth: (h: (req: unknown, ctx: unknown) => unknown) => (req: unknown) => h(req, { userId: "u1", params: Promise.resolve({ id: "a1" }) }),
}));
vi.mock("@/lib/rate-limit", () => ({
  consumeOnce: async (k: string) => !m.consumed.has(k) && !!m.consumed.add(k),
  releaseOnce: async (k: string) => void m.consumed.delete(k),
}));
vi.mock("@/lib/ebay/oauth", () => ({ getValidToken: vi.fn().mockResolvedValue("t") }));
vi.mock("@/lib/ebay/trading", () => ({ fetchSellerUserInfo: vi.fn().mockResolvedValue({ ack: "Failure" }), fetchSellingLimitsLeft: vi.fn().mockResolvedValue({ qty: null, amount: null }) }));
vi.mock("@/lib/ebay/client", () => ({ EbayClient: class { get = m.get; } }));
vi.mock("@/lib/ebay/store-subscription", async (orig) => ({ ...(await orig<object>()), fetchStoreTier: m.tier }));
vi.mock("@/lib/ebay/reauth-requeue", () => ({ requeuePendingListings: m.requeue }));
vi.mock("@/lib/queues", () => ({ publishListingQueue: { getDelayed: m.getDelayed } }));
vi.mock("@/lib/ebay/listing-recheck", () => ({ startListingRecheck: m.start, getListingRecheckStatus: vi.fn() }));
vi.mock("@/lib/telegram", () => ({ notifyUserTelegram: vi.fn() }));

import { POST } from "@/app/api/ebay/accounts/[id]/recheck/route";

const account = {
  id: "a1", marketplace: "EBAY_GB", needsReauth: false, oauthTokenEncrypted: "x",
  sellingLimitQty: 10, sellingLimitAmount: 500, sellingLimitCurrency: "USD", feedbackScore: 1, ebayRegisteredAt: null,
  limitPausedUntil: new Date(Date.now() + 86_400_000),
};
const call = async (kind?: string) => {
  const res = await (POST as unknown as (r: Request) => Promise<Response>)(
    new Request("http://x", { method: "POST", ...(kind ? { body: JSON.stringify({ kind }) } : {}) })
  );
  return { status: res.status, body: await res.json() };
};
const limit = (quantity: number, value: number) => m.get.mockResolvedValue({ sellingLimit: { quantity, amount: { value, currency: "USD" } } });

beforeEach(() => {
  vi.clearAllMocks();
  m.consumed.clear();
  m.findFirst.mockResolvedValue(account);
  m.findUnique.mockResolvedValue(account);
  m.updateMany.mockResolvedValue({ count: 1 });
  m.getDelayed.mockResolvedValue([
    { id: "publish-listing-l1-limit-1", data: { ebayAccountId: "a1" }, promote: m.promote },
    { id: "publish-listing-l2-hold-1", data: { ebayAccountId: "a1" }, promote: m.promote },
    { id: "publish-listing-l3-limit-1", data: { ebayAccountId: "other" }, promote: m.promote },
  ]);
  m.tier.mockResolvedValue({ tier: "BASIC", freeListings: 1000 });
  m.start.mockResolvedValue(true);
  m.promote.mockResolvedValue(undefined);
});

describe("limit", () => {
  it("gövde yoksa limits; yükseldiyse durdurma kalkar ve yalnız limit yüzünden ertelenen işler öne çekilir", async () => {
    limit(20, 500);
    const r = await call();
    expect(r.body.message).toContain("devam ediyor");
    expect(m.updateMany.mock.calls[0][0]).toMatchObject({ where: { id: "a1", limitPausedUntil: { gt: expect.any(Date) } }, data: { limitPausedUntil: null } });
    expect(m.promote).toHaveBeenCalledTimes(1);
    expect(m.requeue).toHaveBeenCalledWith("a1");
  });

  it("aynı → durdurma kalır", async () => {
    limit(10, 500);
    const r = await call("limits");
    expect(r.body.message).toContain("aynı");
    expect(m.updateMany).not.toHaveBeenCalled();
    expect(m.requeue).not.toHaveBeenCalled();
  });

  it("okunamadı → 502, durdurma kalır, hak geri verilir", async () => {
    m.get.mockRejectedValue(new Error("500"));
    expect((await call("limits")).status).toBe(502);
    expect(m.updateMany).not.toHaveBeenCalled();
    expect(m.consumed.size).toBe(0);
  });
});

describe("hak ve sahiplik", () => {
  it("başarılı işlem hakkı harcar; türler ayrı", async () => {
    expect((await call("store")).body.message).toContain("Basic");
    expect((await call("store")).status).toBe(429);
    expect((await call("listings")).status).toBe(200);
  });

  it("paket okunamadı / kuyruk hatası → hak geri verilir", async () => {
    m.tier.mockResolvedValue(null);
    expect((await call("store")).status).toBe(502);
    m.start.mockRejectedValue(new Error("redis"));
    expect((await call("listings")).status).toBe(502);
    expect(m.consumed.size).toBe(0);
    expect(m.update).not.toHaveBeenCalled();
  });

  it("başkasının mağazası 404, kopuk mağaza 409; hak harcanmaz", async () => {
    m.findFirst.mockResolvedValue(null);
    expect((await call("store")).status).toBe(404);
    expect(m.findFirst.mock.calls[0][0].where).toEqual({ id: "a1", userId: "u1" });
    m.findFirst.mockResolvedValue({ ...account, needsReauth: true });
    expect((await call("store")).status).toBe(409);
    expect(m.consumed.size).toBe(0);
  });

  it("bilinmeyen tür 400", async () => {
    expect((await call("x")).status).toBe(400);
  });
});
