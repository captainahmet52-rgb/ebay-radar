import { beforeEach, describe, expect, it, vi } from "vitest";

type Job = { data: Record<string, unknown>; log: (m: string) => void };
let processor: ((job: Job) => Promise<void>) | null = null;

vi.mock("bullmq", () => ({
  Worker: class {
    constructor(_name: string, p: (job: Job) => Promise<void>) {
      processor = p;
    }
    on() {
      return this;
    }
  },
}));

const productFindUnique = vi.fn();
const productUpdate = vi.fn();
const depotUpdateMany = vi.fn();

vi.mock("@/lib/prisma", () => ({
  prisma: {
    product: { findUnique: (...a: unknown[]) => productFindUnique(...a), update: (...a: unknown[]) => productUpdate(...a) },
    depotProduct: { updateMany: (...a: unknown[]) => depotUpdateMany(...a) },
    stockSnapshot: { create: vi.fn().mockResolvedValue({}) },
    listing: { findMany: vi.fn().mockResolvedValue([]), updateMany: vi.fn() },
  },
}));
vi.mock("@/lib/repricer", () => ({
  calculateEbayPriceForMarket: vi.fn(),
  isPriceSpike: vi.fn().mockReturnValue(false),
  determineQty: vi.fn().mockReturnValue(5),
  isSignificantChange: vi.fn().mockReturnValue(false),
}));
vi.mock("@/lib/queues", () => ({ updateListingQueue: { add: vi.fn() }, publishListingQueue: { add: vi.fn() } }));
vi.mock("@/lib/listing-events", () => ({ recordListingEventsSafe: vi.fn() }));

import { createPollProductWorker } from "../worker/jobs/poll-product";

const run = (prefetched: Record<string, unknown>) =>
  processor!({ data: { productId: "p1", prefetched }, log: () => {} });

beforeEach(() => {
  productFindUnique.mockReset();
  productUpdate.mockReset();
  depotUpdateMany.mockReset();
  productFindUnique.mockResolvedValue({ id: "p1", asin: "B0POLL0001", amazonMarket: "UK", status: "active", pollTier: "normal", amazonPrice: null, calculatedEbayPrice: null, listings: [] });
  productUpdate.mockResolvedValue({});
  depotUpdateMany.mockResolvedValue({ count: 1 });
  createPollProductWorker({} as never);
});

describe("poll-product → DepotProduct.isPrime", () => {
  it("isPrime=true: yalnız ürünün KENDİ pazarındaki depo satırına true yazılır", async () => {
    await run({ price: null, stockStatus: "in_stock", stockQty: null, isPrime: true });
    expect(depotUpdateMany).toHaveBeenCalledWith({ where: { asin: "B0POLL0001", amazonMarket: "UK" }, data: { isPrime: true } });
    expect(productUpdate.mock.calls[0][0].data.isPrime).toBe(true); // Product davranışı değişmedi
  });

  it("isPrime=false: depo satırı DEĞİŞMEZ (stok taramasındaki false güvenilmez); Product.isPrime eskisi gibi false yazılır", async () => {
    await run({ price: null, stockStatus: "in_stock", stockQty: null, isPrime: false });
    expect(depotUpdateMany).not.toHaveBeenCalled();
    expect(productUpdate.mock.calls[0][0].data.isPrime).toBe(false);
  });

  it("isPrime gelmediyse (undefined) depoya dokunulmaz", async () => {
    await run({ price: null, stockStatus: "in_stock", stockQty: null });
    expect(depotUpdateMany).not.toHaveBeenCalled();
  });

  it("depo yazımı hata verse bile tarama tamamlanır", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    depotUpdateMany.mockRejectedValue(new Error("db"));
    await expect(run({ price: null, stockStatus: "in_stock", stockQty: null, isPrime: true })).resolves.toBeUndefined();
  });

  it("hazır veri (prefetched) yoksa eklenti beklenir: ürüne/sayaçlara DOKUNULMAZ, eBay'e iş gitmez", async () => {
    const log = vi.fn();
    await processor!({ data: { productId: "p1" }, log });
    expect(productUpdate).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(expect.stringContaining("eklenti bekleniyor"));
  });

  it("eklenti verisinde lastScrapeSource her zaman 'extension'", async () => {
    await run({ price: null, stockStatus: "in_stock", stockQty: null });
    expect(productUpdate.mock.calls[0][0].data.lastScrapeSource).toBe("extension");
  });
});
