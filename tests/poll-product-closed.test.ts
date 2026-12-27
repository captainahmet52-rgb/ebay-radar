import { beforeEach, describe, expect, it, vi } from "vitest";

type Job = { data: Record<string, unknown>; log: (m: string) => void };
const q = vi.hoisted(() => ({ update: vi.fn(), publish: vi.fn(), findUnique: vi.fn(), updateMany: vi.fn(), processor: null as ((job: Job) => Promise<void>) | null }));

vi.mock("bullmq", () => ({
  Worker: class {
    constructor(_name: string, p: (job: Job) => Promise<void>) {
      q.processor = p;
    }
    on() {
      return this;
    }
  },
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    product: { findUnique: q.findUnique, update: vi.fn() },
    stockSnapshot: { create: vi.fn().mockResolvedValue({}) },
    listing: { updateMany: q.updateMany },
  },
}));
vi.mock("@/lib/repricer", () => ({
  calculateEbayPriceForMarket: async () => ({ ebayPrice: 20 }),
  isPriceSpike: () => false,
  determineQty: () => 3,
  isSignificantChange: () => true,
}));
vi.mock("@/lib/cross-market", () => ({ AD_FEE_SELECT: {}, resolveExtraCosts: () => ({}), withAdFee: (extras: object) => extras }));
vi.mock("@/lib/margin-tiers", () => ({ resolveMarginRate: () => 0.2 }));
vi.mock("@/lib/queues", () => ({ updateListingQueue: { add: q.update }, publishListingQueue: { add: q.publish } }));
vi.mock("@/lib/listing-events", () => ({ recordListingEventsSafe: vi.fn() }));

import { createPollProductWorker } from "../worker/jobs/poll-product";

const listing = (id: string) => ({ id, userId: "u1", ebayAccountId: "a1", ebaySite: "EBAY_US", ebayListingId: id, status: "active", currentPrice: 10, currentQty: 1, lastEbayError: null, ebayAccount: { isActive: true, needsReauth: false } });

beforeEach(() => {
  vi.clearAllMocks();
  q.findUnique.mockResolvedValue({ id: "p1", asin: "B000000001", amazonMarket: "US", status: "active", amazonPrice: 10, listings: [listing("open"), listing("closed")] });
  q.updateMany.mockImplementation(async (a) => ({ count: a.where.id === "closed" ? 0 : 1 }));
  createPollProductWorker({} as never);
});

describe("poll-product: tarama sırasında kapatılan ilan", () => {
  it("geri açılmaz, eBay işi kuyruğa girmez", async () => {
    await q.processor!({ data: { productId: "p1", prefetched: { price: 10, stockStatus: "in_stock", stockQty: null } }, log: () => {} });
    expect(q.updateMany.mock.calls[0][0].where).toEqual({ id: "open", status: { not: "ended" } });
    expect(q.update.mock.calls.map((c) => c[1].listingId)).toEqual(["open"]);
  });
});
