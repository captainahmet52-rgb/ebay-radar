import { describe, it, expect, vi, beforeEach } from "vitest";

// Otomatik sipariş motorunun PARA akışı: bellekte sahte DB + sahte CJ/Shopify.
// Değişmezler: çift sipariş yok, çift tahsil yok, kayıp para yok.

type Row = Record<string, unknown>;

const h = vi.hoisted(() => {
  const db = {
    orders: new Map<string, Row>(),
    users: new Map<string, Row>(),
    ledger: [] as Row[],
  };

  // Prisma where/data alt kümesi: eşitlik, {in}, {gte}, {increment}, {decrement}
  function matches(row: Row, where: Row): boolean {
    return Object.entries(where).every(([k, cond]) => {
      const v = row[k];
      if (cond !== null && typeof cond === "object" && !Array.isArray(cond)) {
        const c = cond as { in?: unknown[]; gte?: number };
        if (c.in) return c.in.includes(v);
        if (c.gte !== undefined) return typeof v === "number" && v >= c.gte;
      }
      return v === cond;
    });
  }
  function apply(row: Row, data: Row): void {
    for (const [k, val] of Object.entries(data)) {
      if (val !== null && typeof val === "object" && !Array.isArray(val) && !(val instanceof Date)) {
        const op = val as { increment?: number; decrement?: number };
        if (op.increment !== undefined) row[k] = ((row[k] as number) ?? 0) + op.increment;
        else if (op.decrement !== undefined) row[k] = ((row[k] as number) ?? 0) - op.decrement;
        continue;
      }
      row[k] = val;
    }
  }
  function table(map: Map<string, Row>) {
    return {
      findUnique: async ({ where }: { where: { id: string } }) => {
        const r = map.get(where.id);
        return r ? { ...r } : null;
      },
      update: async ({ where, data }: { where: { id: string }; data: Row }) => {
        const r = map.get(where.id);
        if (!r) throw new Error("not found");
        apply(r, data);
        return { ...r };
      },
      updateMany: async ({ where, data }: { where: Row; data: Row }) => {
        let count = 0;
        for (const r of map.values()) {
          if (matches(r, where)) {
            apply(r, data);
            count += 1;
          }
        }
        return { count };
      },
    };
  }
  const client = {
    shopifyOrder: table(db.orders),
    user: table(db.users),
    creditTransaction: { create: async ({ data }: { data: Row }) => db.ledger.push(data) },
    shopifyListing: {
      findMany: async () => [{ shopifyProductId: "gid://p/1", product: { shopifySupplierId: "sup1" } }],
    },
    productSupplier: {
      findMany: async () => [
        {
          id: "sup1",
          externalVariantId: "v1",
          logisticName: "CJPacket",
          fromCountryCode: "US",
          costUsd: 8,
          shippingUsd: 2,
          stockQty: 50,
          lastCheckedAt: new Date(),
          lastError: null,
        },
      ],
    },
  };
  // Transaction: hata olursa durumu geri sar (gerçek DB gibi)
  const prisma = {
    ...client,
    $transaction: async <T,>(fn: (tx: typeof client) => Promise<T>): Promise<T> => {
      const snapOrders = new Map([...db.orders].map(([k, v]) => [k, { ...v }]));
      const snapUsers = new Map([...db.users].map(([k, v]) => [k, { ...v }]));
      const ledgerLen = db.ledger.length;
      try {
        return await fn(client);
      } catch (err) {
        db.orders.clear();
        snapOrders.forEach((v, k) => db.orders.set(k, v));
        db.users.clear();
        snapUsers.forEach((v, k) => db.users.set(k, v));
        db.ledger.length = ledgerLen;
        throw err;
      }
    },
  };
  return { db, prisma };
});

vi.mock("@/lib/prisma", () => ({ prisma: h.prisma }));
vi.mock("@/lib/crypto", () => ({ decryptToken: () => "token" }));
vi.mock("@/lib/admin-notify", () => ({
  notifyAutoFulfillFailed: vi.fn(async () => {}),
  notifyAutoFulfillAttention: vi.fn(async () => {}),
  notifyInsufficientBalance: vi.fn(async () => {}),
}));
vi.mock("@/lib/shopify/fulfillment", () => ({
  fetchOrderForFulfillment: vi.fn(),
  fulfillOrderWithTracking: vi.fn(async () => true),
}));
vi.mock("@/lib/cj/orders", () => ({
  createCjOrder: vi.fn(),
  payCjOrder: vi.fn(),
  getCjOrderDetail: vi.fn(),
  deleteCjOrder: vi.fn(async () => {}),
}));

import { CjApiError } from "@/lib/cj/client";
import { createCjOrder, deleteCjOrder, getCjOrderDetail, payCjOrder } from "@/lib/cj/orders";
import { fetchOrderForFulfillment, fulfillOrderWithTracking } from "@/lib/shopify/fulfillment";
import { placeAutoFulfillOrder, reconcileAutoFulfillOrder, syncAutoFulfillTracking } from "@/lib/cj/auto-fulfill";

const log = () => {};
const create = vi.mocked(createCjOrder);
const pay = vi.mocked(payCjOrder);
const detail = vi.mocked(getCjOrderDetail);
const del = vi.mocked(deleteCjOrder);
const live = vi.mocked(fetchOrderForFulfillment);
const fulfill = vi.mocked(fulfillOrderWithTracking);

function liveOrder(over: Record<string, unknown> = {}) {
  return {
    cancelled: false,
    test: false,
    hasMoreLineItems: false,
    revenue: { amount: 30, currency: "USD" },
    financialStatus: "PAID",
    fulfillmentStatus: "UNFULFILLED",
    email: "buyer@example.com",
    shippingAddress: {
      name: "Jane Doe",
      address1: "1 Main St",
      city: "Austin",
      province: "Texas",
      provinceCode: "TX",
      zip: "73301",
      country: "United States",
      countryCodeV2: "US",
      phone: null,
    },
    lineItems: [{ id: "li1", quantity: 1, productId: "gid://p/1" }],
    ...over,
  } as Awaited<ReturnType<typeof fetchOrderForFulfillment>>;
}

const order = () => h.db.orders.get("o1") as Row;
const balance = () => h.db.users.get("u1")?.creditBalanceUsd as number;
const coded = (msg: string) => new CjApiError(msg, 1600100, null, 200);
const network = (msg: string) => new CjApiError(msg, null, null, null);
const cjDetail = (status: string) => ({
  orderId: "cj1",
  orderNum: "LA-o1",
  orderStatus: status,
  orderAmountUsd: 10,
  trackNumber: null,
  logisticName: null,
  trackingUrl: null,
});

beforeEach(() => {
  vi.clearAllMocks();
  h.db.orders.clear();
  h.db.users.clear();
  h.db.ledger.length = 0;
  h.db.users.set("u1", { id: "u1", creditBalanceUsd: 100 });
  h.db.orders.set("o1", {
    id: "o1",
    userId: "u1",
    name: "#1001",
    shopifyOrderId: "gid://o/1",
    shopifyAccountId: "acc1",
    stockIssueStatus: null,
    cjOrderId: null,
    cjOrderAttempt: 0,
    autoFulfillApprovedLossUsd: null,
    fulfillChargedUsd: null,
    shopifyCreatedAt: new Date(),
    autoFulfillStatus: "pending",
    shopifyAccount: { shopDomain: "s.myshopify.com", accessTokenEncrypted: "enc", uninstalledAt: null, autoFulfillEnabled: true },
  });
  live.mockResolvedValue(liveOrder());
  detail.mockResolvedValue(null);
  create.mockResolvedValue({ orderId: "cj1", orderAmountUsd: 10, orderStatus: "UNPAID" });
  pay.mockResolvedValue(undefined);
});

describe("placeAutoFulfillOrder", () => {
  it("places, charges once and pays once on the happy path", async () => {
    expect(await placeAutoFulfillOrder("o1", log)).toBe("placed");
    expect(balance()).toBe(90);
    expect(h.db.ledger).toHaveLength(1);
    expect(create).toHaveBeenCalledTimes(1);
    expect(pay).toHaveBeenCalledTimes(1);
    expect(order().fulfillChargedUsd).toBe(10);
  });

  it("does not process the same order twice (claim gate)", async () => {
    await placeAutoFulfillOrder("o1", log);
    expect(await placeAutoFulfillOrder("o1", log)).toBe("skipped");
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("keeps the charge and marks unknown when the pay response is lost", async () => {
    pay.mockRejectedValueOnce(network("timeout"));
    expect(await placeAutoFulfillOrder("o1", log)).toBe("unknown");
    expect(balance()).toBe(90);
    expect(order().cjOrderId).toBe("cj1");
  });

  it("refunds and abandons the CJ order when CJ rejects payment and the order is unpaid", async () => {
    pay.mockRejectedValueOnce(coded("balance not enough"));
    detail.mockResolvedValueOnce(null).mockResolvedValueOnce(cjDetail("UNPAID"));
    expect(await placeAutoFulfillOrder("o1", log)).toBe("failed");
    expect(balance()).toBe(100);
    expect(order().fulfillChargedUsd).toBeNull();
    expect(del).toHaveBeenCalledWith("cj1");
    expect(order().cjOrderAttempt).toBe(1);
  });

  it("does NOT refund when CJ rejects payment but the order is actually paid", async () => {
    pay.mockRejectedValueOnce(coded("order already paid"));
    detail.mockResolvedValueOnce(null).mockResolvedValueOnce(cjDetail("PENDING"));
    expect(await placeAutoFulfillOrder("o1", log)).toBe("placed");
    expect(balance()).toBe(90);
  });

  it("treats a rate-limit error on pay as uncertain, not as a rejection", async () => {
    pay.mockRejectedValueOnce(new CjApiError("Too many requests", 1600200, null, 429));
    expect(await placeAutoFulfillOrder("o1", log)).toBe("unknown");
    expect(balance()).toBe(90);
  });

  it("waits for balance and deletes the unpaid CJ order when the real amount is not covered", async () => {
    h.db.users.set("u1", { id: "u1", creditBalanceUsd: 10.5 }); // tahmin (10) geçer, gerçek tutar (12) geçmez
    create.mockResolvedValueOnce({ orderId: "cj1", orderAmountUsd: 12, orderStatus: "UNPAID" });
    expect(await placeAutoFulfillOrder("o1", log)).toBe("awaiting_balance");
    expect(balance()).toBe(10.5);
    expect(h.db.ledger).toHaveLength(0);
    expect(del).toHaveBeenCalledWith("cj1");
    expect(pay).not.toHaveBeenCalled();
  });

  it("never creates a CJ order when the lookup fails (could duplicate)", async () => {
    detail.mockRejectedValueOnce(network("socket hang up"));
    expect(await placeAutoFulfillOrder("o1", log)).toBe("pending");
    expect(create).not.toHaveBeenCalled();
  });

  it("reuses an existing unpaid CJ order instead of creating a second one", async () => {
    detail.mockResolvedValueOnce(cjDetail("UNPAID"));
    expect(await placeAutoFulfillOrder("o1", log)).toBe("placed");
    expect(create).not.toHaveBeenCalled();
    expect(balance()).toBe(90);
  });

  it("asks the seller before placing an order at a loss", async () => {
    live.mockResolvedValueOnce(liveOrder({ revenue: { amount: 8, currency: "USD" } }));
    expect(await placeAutoFulfillOrder("o1", log)).toBe("loss_review");
    expect(create).not.toHaveBeenCalled();
    expect(balance()).toBe(100);
  });

  it("places a loss order once the seller approved that loss", async () => {
    live.mockResolvedValueOnce(liveOrder({ revenue: { amount: 8, currency: "USD" } }));
    await placeAutoFulfillOrder("o1", log);
    const loss = order().autoFulfillLossUsd as number;
    expect(loss).toBeGreaterThan(0);
    Object.assign(h.db.orders.get("o1")!, { autoFulfillStatus: "pending", autoFulfillApprovedLossUsd: loss });
    live.mockResolvedValueOnce(liveOrder({ revenue: { amount: 8, currency: "USD" } }));
    expect(await placeAutoFulfillOrder("o1", log)).toBe("placed");
  });

  it("asks again when the real loss is much bigger than the approved one", async () => {
    Object.assign(h.db.orders.get("o1")!, { autoFulfillApprovedLossUsd: 0.5 });
    live.mockResolvedValueOnce(liveOrder({ revenue: { amount: 8, currency: "USD" } }));
    expect(await placeAutoFulfillOrder("o1", log)).toBe("loss_review");
    expect(create).not.toHaveBeenCalled();
  });

  it("does not auto-place Shopify test orders", async () => {
    live.mockResolvedValueOnce(liveOrder({ test: true }));
    expect(await placeAutoFulfillOrder("o1", log)).toBe("manual");
    expect(create).not.toHaveBeenCalled();
  });
});

describe("reconcileAutoFulfillOrder", () => {
  it("completes the payment when the seller was charged but CJ is unpaid", async () => {
    Object.assign(h.db.orders.get("o1")!, { autoFulfillStatus: "unknown", cjOrderId: "cj1", fulfillChargedUsd: 10 });
    h.db.users.set("u1", { id: "u1", creditBalanceUsd: 90 });
    detail.mockResolvedValueOnce(cjDetail("UNPAID"));
    expect(await reconcileAutoFulfillOrder("o1", log)).toBe("placed");
    expect(pay).toHaveBeenCalledWith("cj1");
    expect(balance()).toBe(90);
  });

  it("refunds and requeues when the CJ order was never created", async () => {
    Object.assign(h.db.orders.get("o1")!, { autoFulfillStatus: "unknown", fulfillChargedUsd: 10 });
    h.db.users.set("u1", { id: "u1", creditBalanceUsd: 90 });
    detail.mockResolvedValueOnce(null);
    expect(await reconcileAutoFulfillOrder("o1", log)).toBe("pending");
    expect(balance()).toBe(100);
  });

  it("leaves the order alone when CJ cannot be queried", async () => {
    Object.assign(h.db.orders.get("o1")!, { autoFulfillStatus: "unknown", cjOrderId: "cj1", fulfillChargedUsd: 10 });
    detail.mockRejectedValueOnce(network("timeout"));
    expect(await reconcileAutoFulfillOrder("o1", log)).toBe("unknown");
    expect(order().fulfillChargedUsd).toBe(10);
  });

  it("refunds only once even if reconcile runs twice", async () => {
    Object.assign(h.db.orders.get("o1")!, { autoFulfillStatus: "unknown", cjOrderId: "cj1", fulfillChargedUsd: 10 });
    h.db.users.set("u1", { id: "u1", creditBalanceUsd: 90 });
    detail.mockResolvedValue(cjDetail("CANCELLED"));
    await reconcileAutoFulfillOrder("o1", log);
    await reconcileAutoFulfillOrder("o1", log);
    expect(balance()).toBe(100);
    expect(h.db.ledger.filter((l) => l.type === "refund")).toHaveLength(1);
  });
});

describe("syncAutoFulfillTracking", () => {
  const placed = () =>
    Object.assign(h.db.orders.get("o1")!, { autoFulfillStatus: "placed", cjOrderId: "cj1", fulfillChargedUsd: 10 });
  const shippedDetail = () => ({ ...cjDetail("SHIPPED"), trackNumber: " 9400TRACK ", logisticName: "USPS", trackingUrl: "https://t/1" });

  beforeEach(() => {
    h.db.users.set("u1", { id: "u1", creditBalanceUsd: 90 });
    fulfill.mockResolvedValue(true);
  });

  it("skips orders that were never placed at CJ", async () => {
    expect(await syncAutoFulfillTracking("o1", log)).toBe("skipped");
    expect(detail).not.toHaveBeenCalled();
  });

  it("waits while CJ has no tracking number yet", async () => {
    placed();
    detail.mockResolvedValueOnce(cjDetail("PAID"));
    expect(await syncAutoFulfillTracking("o1", log)).toBe("placed");
    expect(fulfill).not.toHaveBeenCalled();
  });

  it("marks the Shopify order shipped with the tracking number", async () => {
    placed();
    detail.mockResolvedValueOnce(shippedDetail());
    expect(await syncAutoFulfillTracking("o1", log)).toBe("shipped");
    expect(fulfill).toHaveBeenCalledWith("s.myshopify.com", "token", "gid://o/1", {
      number: "9400TRACK",
      company: "USPS",
      url: "https://t/1",
    });
    expect(order()).toMatchObject({ autoFulfillStatus: "shipped", trackingNumber: "9400TRACK", trackingCompany: "USPS" });
    expect(balance()).toBe(90); // kargo parası iade edilmez
  });

  it("keeps the order and retries later when Shopify rejects the write", async () => {
    placed();
    detail.mockResolvedValueOnce(shippedDetail());
    fulfill.mockRejectedValueOnce(new Error("403 forbidden"));
    expect(await syncAutoFulfillTracking("o1", log)).toBe("placed");
    expect(order().autoFulfillStatus).toBe("placed");
    expect(order().autoFulfillError).toMatch(/403/);
    expect(order().trackingNumber).toBe("9400TRACK");
  });

  it("hands over to the seller when Shopify has no open fulfillment", async () => {
    placed();
    detail.mockResolvedValueOnce(shippedDetail());
    fulfill.mockResolvedValueOnce(false);
    expect(await syncAutoFulfillTracking("o1", log)).toBe("manual");
    expect(order().autoFulfillStatus).toBe("manual");
    expect(balance()).toBe(90);
  });

  it("refunds the seller exactly once when CJ cancels the order", async () => {
    placed();
    detail.mockResolvedValue(cjDetail("CANCELLED"));
    expect(await syncAutoFulfillTracking("o1", log)).toBe("failed");
    await syncAutoFulfillTracking("o1", log);
    expect(balance()).toBe(100);
    expect(h.db.ledger.filter((l) => l.type === "refund")).toHaveLength(1);
    expect(order().autoFulfillStatus).toBe("failed");
  });
});
