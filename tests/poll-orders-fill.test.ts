import { beforeEach, describe, expect, it, vi } from "vitest";

let processor: ((job: { data: object; log: () => void }) => Promise<void>) | null = null;
vi.mock("bullmq", () => ({
  Worker: class {
    constructor(_n: string, p: typeof processor) {
      processor = p;
    }
    on() {
      return this;
    }
  },
}));
const m = vi.hoisted(() => ({
  findFirst: vi.fn(),
  updateMany: vi.fn(),
  create: vi.fn(),
  orders: vi.fn(),
  recompute: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    ebayAccount: { findUnique: vi.fn(async () => ({ id: "a1", adRatePct: 7 })) },
    order: { findFirst: m.findFirst, updateMany: m.updateMany, create: m.create },
    listing: { findFirst: vi.fn() },
  },
}));
vi.mock("@/lib/ebay/fulfillment", () => ({ getNewOrders: m.orders }));
vi.mock("@/lib/orders/real-profit", () => ({ recomputeOrderProfit: m.recompute }));
vi.mock("@/lib/queues", () => ({ verifyOrderQueue: { add: vi.fn() } }));
vi.mock("@/lib/telegram", () => ({ notifyUserTelegram: vi.fn() }));

import { createPollOrdersWorker } from "../worker/jobs/poll-orders";

const LAST = new Date("2026-12-20T10:00:00Z");
const ebay = { orderId: "E1", lineItems: [], totalAmount: "30.00", marketplaceFee: 4.2, soldViaAd: true };
const empty = { id: "o1", soldPrice: null, ebayFeeActual: null, soldViaAd: null, adRatePct: null };
const run = async (existing: object | null, order: object = ebay) => {
  m.findFirst.mockResolvedValueOnce({ createdAt: LAST }).mockResolvedValueOnce(existing);
  m.orders.mockResolvedValue([order]);
  createPollOrdersWorker({} as never);
  await processor!({ data: { ebayAccountId: "a1" }, log: () => {} });
};

beforeEach(() => {
  vi.clearAllMocks();
  m.findFirst.mockReset();
  m.updateMany.mockResolvedValue({ count: 1 });
});

describe("var olan siparişte doldurma", () => {
  it("boş alanlar dolar, kâr yenilenir; geriye bakılır", async () => {
    await run(empty);
    expect(m.updateMany.mock.calls.map((c) => c[0].data)).toEqual([
      { soldPrice: 30 },
      { ebayFeeActual: 4.2 },
      { soldViaAd: true },
      { adRatePct: 7 },
    ]);
    expect(m.recompute).toHaveBeenCalledWith("o1");
    expect(m.orders.mock.calls[0][1].getTime()).toBeLessThan(LAST.getTime());
  });
  it("dolu siparişe yazılmaz", async () => {
    await run({ id: "o1", soldPrice: 29, ebayFeeActual: 3, soldViaAd: true, adRatePct: 5 });
    expect(m.updateMany).not.toHaveBeenCalled();
    expect(m.recompute).not.toHaveBeenCalled();
  });
  it("eski tarihli kayıtsız sipariş yaratılmaz", async () => {
    await run(null, { ...ebay, creationDate: "2026-12-19T00:00:00Z" });
    expect(m.create).not.toHaveBeenCalled();
  });
});
