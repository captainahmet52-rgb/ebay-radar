import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createMany: vi.fn(),
  updateMany: vi.fn(),
  findMany: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: { scanRequest: { createMany: mocks.createMany, updateMany: mocks.updateMany, findMany: mocks.findMany } },
}));
vi.mock("@/lib/scanner/agents", () => ({ recordWork: vi.fn() }));

import { enqueueRequests, leaseRequests } from "@/lib/scanner/requests";

const ASIN = "B0TEST0001";

beforeEach(() => {
  Object.values(mocks).forEach((m) => m.mockReset());
  mocks.createMany.mockResolvedValue({ count: 0 });
  mocks.updateMany.mockResolvedValue({ count: 0 });
});

const updates = () => mocks.updateMany.mock.calls.map((c) => c[0] as { where: Record<string, unknown>; data: Record<string, unknown> });

describe("enqueueRequests: öncelik yükseltme", () => {
  it("'order' kaynağı bekleyen satırın kaynağını 'order' yapar (order'dan aşağı inmez)", async () => {
    await enqueueRequests("product", "US", [ASIN], "order");
    const raise = updates().find((u) => u.data.source === "order");
    expect(raise?.where).toMatchObject({ kind: "product", market: "US", status: "pending", source: { not: "order" } });
  });

  it("'listing' kaynağı 'order'ı ezmez: yalnız order/listing dışındakileri yükseltir", async () => {
    await enqueueRequests("product", "US", [ASIN], "listing");
    const raise = updates().find((u) => u.data.source === "listing");
    expect(raise?.where).toMatchObject({ status: "pending", source: { notIn: ["order", "listing"] } });
  });

  it("radar kaynağı hiçbir kaynağı değiştirmez", async () => {
    await enqueueRequests("product", "US", [ASIN], "radar");
    expect(updates().some((u) => "source" in u.data)).toBe(false);
  });

  it("freshAfter: bu tarihten eski 'done' satırı sıfırlanır (varsayılan 24 saat kuralı yerine)", async () => {
    const freshAfter = new Date("2026-12-20T10:00:00Z");
    await enqueueRequests("product", "US", [ASIN], "order", { freshAfter });
    const reset = updates().find((u) => u.data.status === "pending");
    expect(JSON.stringify(reset?.where)).toContain(freshAfter.toISOString());
  });

  it("mağaza satış sayfası (seller:) 6 saatte bir, diğerleri 24 saatte bir yenilenir", async () => {
    await enqueueRequests("ebay_search", "US", ["seller:guttidirect", "blue mug"], "sold_search");
    await enqueueRequests("ebay_sales", "US", ["123456789012"], "radar");
    const [search, sales] = updates().filter((u) => u.data.status === "pending").map((u) => u.where.OR as { value?: unknown; doneAt?: { lt: Date } }[]);
    const hours = (d?: Date) => Math.round((Date.now() - (d?.getTime() ?? 0)) / 3600_000);
    expect(search.map((o) => [o.value, o.doneAt && hours(o.doneAt.lt)])).toEqual([[undefined, undefined], [undefined, 24], [{ startsWith: "seller:" }, 6]]);
    expect(sales).toHaveLength(2);
  });

  it("sıfırlanan satırın createdAt'i yenilenir (bekleme süresi baştan sayılır)", async () => {
    await enqueueRequests("product", "US", [ASIN], "listing");
    const reset = updates().find((u) => u.data.status === "pending");
    expect(reset?.data.createdAt).toBeInstanceOf(Date);
  });
});

describe("leaseRequests: sıra order → listing → diğerleri", () => {
  const agent = { id: "ag1", role: "product", market: "US" } as never;

  it("product türünde kaynak katmanları sırayla sorgulanır, limit aşılmaz", async () => {
    mocks.findMany.mockImplementation(async (arg: { where: { source?: unknown }; take?: number; select?: { id: true } }) => {
      if (arg.select && "kind" in arg.select) return [{ id: "o1", kind: "product", market: "US", value: "A" }];
      const src = arg.where.source;
      const rows = src === "order" ? [{ id: "o1" }] : src === "listing" ? [{ id: "l1" }, { id: "l2" }] : [{ id: "r1" }, { id: "r2" }, { id: "r3" }];
      return rows.slice(0, arg.take);
    });
    await leaseRequests(agent, 4);
    const idCalls = mocks.findMany.mock.calls.map((c) => c[0]).filter((a) => a.select && !("kind" in a.select));
    expect(idCalls.map((a) => a.where.source)).toEqual(["order", "listing", { notIn: ["order", "listing"] }]);
    expect(idCalls.map((a) => a.take)).toEqual([4, 3, 1]);
    const lease = updates().find((u) => u.data.status === "leased");
    expect((lease?.where.id as { in: string[] }).in).toEqual(["o1", "l1", "l2", "r1"]);
  });

  it("order ile limit dolarsa diğer katmanlar sorgulanmaz", async () => {
    mocks.findMany.mockResolvedValue([{ id: "o1" }, { id: "o2" }]);
    await leaseRequests(agent, 2);
    const idCalls = mocks.findMany.mock.calls.map((c) => c[0]).filter((a) => a.select && !("kind" in a.select));
    expect(idCalls).toHaveLength(1);
  });
});
