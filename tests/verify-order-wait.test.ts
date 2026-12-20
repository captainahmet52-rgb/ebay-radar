import { beforeEach, describe, expect, it, vi } from "vitest";

type Job = { data: Record<string, unknown>; log: (m: string) => void };
let processor: ((job: Job) => Promise<void>) | null = null;

vi.mock("bullmq", () => ({
  Worker: class {
    constructor(_n: string, p: (job: Job) => Promise<void>) {
      processor = p;
    }
    on() {
      return this;
    }
  },
}));

const mocks = vi.hoisted(() => ({
  orderFind: vi.fn(),
  orderUpdate: vi.fn(),
  orderUpdateMany: vi.fn(),
  productUpdate: vi.fn(),
  read: vi.fn(),
  fresh: vi.fn(),
  queueAdd: vi.fn(),
  notify: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    order: { findUnique: mocks.orderFind, update: mocks.orderUpdate, updateMany: mocks.orderUpdateMany },
    product: { update: mocks.productUpdate },
    stockSnapshot: { create: vi.fn().mockResolvedValue({}) },
    user: { findUnique: vi.fn().mockResolvedValue({ ebayAutoFulfill: false }) },
    listing: { update: vi.fn() },
  },
}));
vi.mock("@/lib/scanner/live-product", async (orig) => ({
  ...(await orig<typeof import("@/lib/scanner/live-product")>()),
  readLiveAmazonProduct: mocks.read,
  requestFreshAmazonReading: mocks.fresh,
}));
vi.mock("@/lib/repricer", () => ({
  convertSourceToEbayCurrency: vi.fn().mockResolvedValue(10),
  computeSaleProfit: vi.fn().mockReturnValue({ netProfit: 5 }),
}));
vi.mock("@/lib/cross-market", () => ({ resolveExtraCosts: vi.fn().mockReturnValue({ extraSourceFixed: 0, extraRate: 0 }) }));
vi.mock("@/lib/ebay/fulfillment", () => ({ cancelOrder: vi.fn() }));
vi.mock("@/lib/ebay/fulfill-order", () => ({ fulfillEbayOrder: vi.fn() }));
vi.mock("@/lib/admin-notify", () => ({ notifyOrderWaitingForExtension: mocks.notify }));
vi.mock("@/lib/queues", () => ({
  updateListingQueue: { add: vi.fn() },
  verifyOrderQueue: { add: mocks.queueAdd },
}));

import { AmazonDataPendingError, AmazonDataUnreadableError } from "@/lib/scanner/live-product";
import { createVerifyOrderWorker } from "../worker/jobs/verify-order";

const CREATED = new Date("2026-12-20T10:00:00Z");
const run = (data: Record<string, unknown> = {}) => processor!({ data: { orderId: "o1", ...data }, log: () => {} });

beforeEach(() => {
  Object.values(mocks).forEach((m) => m.mockReset());
  mocks.notify.mockResolvedValue(undefined);
  mocks.queueAdd.mockResolvedValue({});
  mocks.orderUpdateMany.mockResolvedValue({ count: 1 });
  mocks.orderFind.mockResolvedValue({
    id: "o1",
    userId: "u1",
    fulfillmentStatus: "pending",
    soldPrice: 30,
    createdAt: CREATED,
    ebayOrderId: "e1",
    listing: {
      id: "l1",
      ebaySite: "EBAY_US",
      ebayAccountId: "a1",
      ebayListingId: "x",
      currentPrice: 30,
      user: {},
      product: { id: "p1", asin: "B0ORDER001", amazonMarket: "UK", amazonPrice: 10, ebayFeeRate: 0.13 },
    },
  });
  createVerifyOrderWorker({} as never);
});

describe("verify-order: eklenti verisini bekleme (fail-closed)", () => {
  it("canlı okuma since=sipariş anı ve source=order ile istenir; stokta ise sipariş doğrulanır", async () => {
    mocks.read.mockResolvedValue({ asin: "B0ORDER001", title: "x", imageUrl: null, price: 10, stockStatus: "in_stock", stockQty: null });
    await run();
    expect(mocks.read).toHaveBeenCalledWith("B0ORDER001", "UK", { since: CREATED, source: "order" });
    expect(mocks.orderUpdate.mock.calls[0][0].data.fulfillmentStatus).toBe("verified");
  });

  it("veri yok → 60 sn sonra aynı iş, sayaçla, benzersiz jobId; sipariş DEĞİŞMEZ", async () => {
    mocks.read.mockRejectedValue(new AmazonDataPendingError());
    await run();
    expect(mocks.queueAdd).toHaveBeenCalledWith(
      "verify-order",
      { orderId: "o1", waits: 1, refreshes: 0 },
      { delay: 60_000, jobId: "verify-order-o1-w1" }
    );
    expect(mocks.orderUpdate).not.toHaveBeenCalled();
    expect(mocks.notify).not.toHaveBeenCalled();
  });

  it("30. beklemede yöneticiye bir kez bildirilir", async () => {
    mocks.read.mockRejectedValue(new AmazonDataPendingError());
    await run({ waits: 29 });
    expect(mocks.notify).toHaveBeenCalledTimes(1);
    expect(mocks.notify).toHaveBeenCalledWith("o1", "u1", "waiting");
    await run({ waits: 30 });
    expect(mocks.notify).toHaveBeenCalledTimes(1);
  });

  it("6 saat dolunca vazgeçer: sipariş 'pending' kalır (onay/iptal yok), Kaptan'a 'failed' olarak görünür, yeni iş eklenmez", async () => {
    mocks.read.mockRejectedValue(new AmazonDataPendingError());
    await run({ waits: 359 });
    expect(mocks.queueAdd).not.toHaveBeenCalled();
    expect(mocks.orderUpdate).not.toHaveBeenCalled();
    expect(mocks.notify).toHaveBeenCalledWith("o1", "u1", "gave_up");
    const call = mocks.orderUpdateMany.mock.calls[0][0];
    // yalnız kimsenin almadığı sipariş: başka durumu ezmez
    expect(call.where).toMatchObject({
      id: "o1",
      managedStatus: "awaiting_admin",
      amazonOrderId: null,
      OR: [{ autoOrderStatus: null }, { autoOrderStatus: "no_balance" }],
    });
    expect(call.data).toEqual({ autoOrderStatus: "failed", autoOrderError: "Amazon sayfası 6 saat okunamadı — kontrol edip elle ver" });
    expect(call.data).not.toHaveProperty("fulfillmentStatus");
  });

  it("okunamayan sayfa → ASLA onaylamaz/iptal etmez; yeni okuma ister (en fazla 3 kez), sonra yalnız bekler", async () => {
    mocks.read.mockRejectedValue(new AmazonDataUnreadableError("redirect"));
    await run();
    expect(mocks.fresh).toHaveBeenCalledWith("B0ORDER001", "UK", "order");
    expect(mocks.queueAdd.mock.calls[0][1]).toMatchObject({ waits: 1, refreshes: 1 });
    expect(mocks.orderUpdate).not.toHaveBeenCalled();
    mocks.fresh.mockClear();
    await run({ refreshes: 3 });
    expect(mocks.fresh).not.toHaveBeenCalled();
  });

  it("beklenmeyen hata yutulmaz (iş düşer, BullMQ yeniden dener)", async () => {
    mocks.read.mockRejectedValue(new Error("db"));
    await expect(run()).rejects.toThrow("db");
  });
});
