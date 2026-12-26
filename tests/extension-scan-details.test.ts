import { readFileSync } from "node:fs";
import vm from "node:vm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const m = vi.hoisted(() => ({
  findMany: vi.fn(),
  updateMany: vi.fn(),
  upsertBuyer: vi.fn(),
  recompute: vi.fn(),
}));
vi.mock("@/lib/extension-auth", () => ({ authenticateExtension: vi.fn(async () => "u1") }));
vi.mock("@/lib/orders/real-profit", () => ({ recomputeOrderProfit: m.recompute }));
vi.mock("@/lib/delivery-photo/service", () => ({ photoTasksForUser: vi.fn(async () => []) }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    order: { findMany: m.findMany, updateMany: m.updateMany },
    amazonBuyer: { findUnique: vi.fn(async () => null), count: vi.fn(async () => 0), upsert: m.upsertBuyer },
  },
}));

import { POST } from "@/app/api/extension/scan/route";

const A = "111-1111111-1111111";
const device = { key: "3f2b8c1e-9d4a-4b6f-8a2e-1c5d7e9f0a1b", name: "Ana hesap" };
const row = (o: object = {}) => ({ id: "o1", amazonOrderId: A, amazonPaidTotal: null, amazonPaidSource: null, ...o });
const scan = async (order: object, rows: object[], body: object = {}) => {
  // ilk sorgu eşleştirme adayları, ikinci sorgu ek bilgiler
  m.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce(rows);
  const res = await POST(new NextRequest("http://x/api", { method: "POST", body: JSON.stringify({ orders: [{ amazonOrderId: A, ...order }], ...body }) }));
  expect(res.status).toBe(200);
  return m.updateMany.mock.calls.map((c) => c[0].data);
};
const paid = { amazonPaidTotal: 20, amazonPaidSource: "scan" };

beforeEach(() => {
  vi.clearAllMocks();
  m.findMany.mockReset();
  m.updateMany.mockResolvedValue({ count: 1 });
  m.upsertBuyer.mockResolvedValue({ id: "b1" });
  m.recompute.mockResolvedValue(undefined);
});

describe("tarama ek bilgileri", () => {
  it("eski gövde (total/device yok): ek yazma yok", async () => {
    expect(await scan({ asins: ["B000000001"] }, [row()])).toEqual([]);
    expect(m.upsertBuyer).not.toHaveBeenCalled();
  });
  it("tek ürün tek sipariş: tutar yazılır, kâr yenilenir", async () => {
    expect(await scan({ total: 20, asins: ["B000000001"] }, [row()])).toEqual([paid]);
    expect(m.recompute).toHaveBeenCalledWith("o1");
  });
  it.each([
    ["çok ürünlü", { total: 20, asins: ["B000000001", "B000000002"] }, [row()]],
    ["ürün listesi yok", { total: 20 }, [row()]],
    ["ürün listesi boş", { total: 20, asins: [] }, [row()]],
    ["iki eBay siparişi", { total: 20, asins: ["B000000001"] }, [row(), row({ id: "o2" })]],
    ["elle girilmiş", { total: 20, asins: ["B000000001"] }, [row({ amazonPaidTotal: 18, amazonPaidSource: "manual" })]],
    ["aynı değer", { total: 20, asins: ["B000000001"] }, [row({ amazonPaidTotal: 20, amazonPaidSource: "scan" })]],
    ["iptal", { total: 20, asins: ["B000000001"], cancelled: true }, [row()]],
  ])("tutar yazılmaz: %s", async (_n, order, rows) => {
    expect(await scan(order, rows as object[])).toEqual([]);
  });
  it("device: hesap açılır, boş siparişlere yazılır; teslim anı işlenir", async () => {
    expect(await scan({ delivered: true }, [row()], { device })).toEqual([{ amazonBuyerId: "b1" }, { deliveredAt: expect.any(Date) }]);
    expect(m.updateMany.mock.calls[0][0].where).toMatchObject({ amazonBuyerId: null, userId: "u1" });
    expect(m.upsertBuyer.mock.calls[0][0].create).toEqual({ userId: "u1", deviceKey: device.key, name: device.name });
  });
});

describe("eklenti: kart başlığındaki Total", () => {
  // background.js'i sahte chrome ile yükler, parseOrdersInPage'i sahte kartla çalıştırır
  const stub: unknown = new Proxy(function () {}, { get: (_t, k) => (k === "then" ? undefined : stub), apply: () => stub });
  const parse = (totalText: string) => {
    const el = (textContent: string) => ({ textContent });
    const item = {
      querySelector: () => el("Total"),
      querySelectorAll: () => [el("Total"), el(totalText)],
    };
    const card = {
      textContent: "",
      querySelector: (s: string) => (s.startsWith(".yohtmlc-order-id") ? el(A) : null),
      querySelectorAll: (s: string) => (s === ".order-header__header-list-item" ? [item] : []),
    };
    const document = { querySelectorAll: () => [{ closest: () => card }] };
    const ctx = vm.createContext({ chrome: stub, document, console, URL, setTimeout, clearTimeout });
    vm.runInContext(readFileSync("extension/background.js", "utf8"), ctx);
    return (vm.runInContext("parseOrdersInPage()", ctx) as { orders: { total?: number }[] }).orders[0].total;
  };
  it("dolar ve sterlin sayıya çevrilir", () => {
    expect(parse("$1,234.56")).toBe(1234.56);
    expect(parse("£12.34")).toBe(12.34);
  });
  it("okunamayan / sıfır tutar gönderilmez", () => {
    expect(parse("EUR 12,34")).toBeUndefined();
    expect(parse("$0.00")).toBeUndefined();
  });
});
