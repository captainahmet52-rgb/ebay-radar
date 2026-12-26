/* eslint-disable @typescript-eslint/no-explicit-any -- sahte prisma */
import { beforeEach, describe, expect, it, vi } from "vitest";

const findFirst = vi.fn();
const update = vi.fn();
let rows: any[] = [];
vi.mock("@/lib/prisma", () => ({ prisma: { scanRequest: {
  findMany: async ({ where, take }: any) => rows.filter((r) => Object.entries(where).every(([k, v]: any) => k === "NOT" ? !r.value.startsWith(v.value.startsWith) : k === "OR" ? v.some((q: any) => Object.entries(q).every(([a, b]: any) => a === "status" ? r.status === b : a === "leasedUntil" ? r.leasedUntil < b.lt : r[a] === b)) : typeof v === "object" && v !== null ? ("not" in v ? r[k] !== v.not : "notIn" in v ? !v.notIn.includes(r[k]) : "in" in v ? v.in.includes(r[k]) : false) : r[k] === v)).slice(0, take || 999).map((r) => ({ id: r.id })),
  updateMany: async ({ where, data }: any) => { for (const r of rows) if (r.id && (!where.id || where.id.in.includes(r.id))) Object.assign(r, data); return { count: 0 }; },
  findFirst: (...a: any[]) => findFirst(...a), update: (...a: any[]) => update(...a),
} }, depotProduct: { updateMany: vi.fn() } }));
vi.mock("@/lib/scanner/agents", () => ({ recordWork: vi.fn() }));

import { sanitizeEbaySearch } from "@/lib/scanner/ebay-search";
import { cleanValue, leaseRequests, submitRequestResults, versionAtLeast } from "@/lib/scanner/requests";

const agent = (version: string | null) => ({ id: "a", role: "ebay_sales", market: "US", version }) as never;
const row = (id: string, kind: string, value: string) => ({ id, kind, market: "US", value, status: "pending", source: "radar", leasedBy: null, leasedUntil: null, createdAt: new Date(id === "search" ? 1 : 2) });

describe("ebay_search", () => {
  it("sanitizes valid data and drops unknown fields; rejects malformed data", () => {
    expect(sanitizeEbaySearch({ state: "ok", total: 2, extra: true, items: [{ itemId: "123456789", title: "Product", price: 3, sold: 2, buyer: "private" }] })).toEqual({ state: "ok", total: 2, items: [{ itemId: "123456789", title: "Product", price: 3, sold: 2 }] });
    expect(sanitizeEbaySearch({ state: "none", total: null, items: [{ itemId: "123456789", title: "x", price: null, sold: 1 }] })).toBeNull();
    expect(sanitizeEbaySearch({ state: "ok", total: null, items: [{ itemId: "bad", title: "x", price: null, sold: 1 }] })).toBeNull();
  });
  it("cleans search values and compares numeric versions", () => {
    expect(cleanValue("ebay_search", "  BLUE   mug ")).toBe("blue mug");
    expect(cleanValue("ebay_search", "blue,mug")).toBeNull();
    expect(versionAtLeast("1.10.0", "1.2.0")).toBe(true);
    expect(versionAtLeast(null, "1.2.0")).toBe(false);
  });
  it("leases search first only to supported extension versions", async () => {
    rows = [row("sales", "ebay_sales", "123456789"), row("search", "ebay_search", "blue mug")];
    const old = await leaseRequests(agent("1.1.0"), 1);
    expect(old.map((x: any) => x.id)).toEqual(["sales"]);
    rows = [row("sales", "ebay_sales", "123456789"), row("search", "ebay_search", "blue mug")];
    const current = await leaseRequests(agent("1.2.1"), 1);
    expect(current.map((x: any) => x.id)).toEqual(["search"]);
  });
  it("accepts only well formed seller values", () => {
    expect(cleanValue("ebay_search", " Seller:Mac_Goods_Co ")).toBe("seller:mac_goods_co");
    for (const bad of ["seller:", "seller:a", "seller:-abc", "seller:two words", "seller:a&_nkw=x", "seller:" + "a".repeat(65)]) expect(cleanValue("ebay_search", bad)).toBeNull();
  });
  it("accepts up to 240 items", () => {
    const items = (n: number) => Array.from({ length: n }, (_, i) => ({ itemId: String(100000000 + i), title: "Product", price: 3, sold: 1 }));
    expect(sanitizeEbaySearch({ state: "ok", total: null, items: items(240) })?.items).toHaveLength(240);
    expect(sanitizeEbaySearch({ state: "ok", total: null, items: items(241) })).toBeNull();
  });

  it("leases seller rows only to 1.3.0 and newer", async () => {
    const both = () => [row("seller", "ebay_search", "seller:readygadgets"), row("search", "ebay_search", "blue mug")];
    rows = both();
    expect((await leaseRequests(agent("1.2.2"), 5)).map((x: any) => x.id)).toEqual(["search"]);
    rows = both();
    expect((await leaseRequests(agent("1.3.0"), 5)).map((x: any) => x.id)).toEqual(["seller", "search"]);
  });
  it("treats malformed submitted result as failure", async () => {
    findFirst.mockResolvedValue({ attempts: 1, kind: "ebay_search", market: "US", value: "blue mug" });
    update.mockResolvedValue({});
    await submitRequestResults(agent("1.2.0"), [{ id: "r", ok: true, result: { state: "ok", items: [] } }]);
    expect(update.mock.calls[0][0].data).toMatchObject({ status: "pending", error: "sonuç şeması geçersiz" });
  });
});
