import { describe, expect, it } from "vitest";
import { buildSupplierOptions, canRequestSourcing, sourcingStateOf } from "@/lib/cj/sourcing-view";

const NOW = new Date("2026-10-22T12:00:00Z");
const ali = { aliCostUsd: 5, aliShippingUsd: 2.5, aliStockStatus: "in_stock", aliStockQty: 50 };
const cj = (over: Partial<Parameters<typeof buildSupplierOptions>[1][number]> = {}) => ({
  id: "s1",
  costUsd: 4,
  shippingUsd: 3,
  shippingDays: "3-5",
  fromCountryCode: "US",
  stockStatus: "in_stock",
  stockQty: 40,
  lastCheckedAt: new Date("2026-10-22T10:00:00Z"),
  lastError: null,
  ...over,
});

describe("canRequestSourcing", () => {
  it("allows a first request and a retry after failure", () => {
    expect(canRequestSourcing(null)).toBe(true);
    expect(canRequestSourcing("failed")).toBe(true);
    expect(canRequestSourcing("submit_failed")).toBe(true);
  });

  it("blocks a request that is queued, searching or found", () => {
    expect(canRequestSourcing("queued")).toBe(false);
    expect(canRequestSourcing("pending")).toBe(false);
    expect(canRequestSourcing("found")).toBe(false);
  });
});

describe("sourcingStateOf", () => {
  it("maps raw statuses to what the seller sees", () => {
    expect(sourcingStateOf(null)).toBe("none");
    expect(sourcingStateOf("queued")).toBe("queued");
    expect(sourcingStateOf("pending")).toBe("searching");
    expect(sourcingStateOf("found")).toBe("found");
    expect(sourcingStateOf("failed")).toBe("not_found");
  });

  it("shows a submit error as queued because the system retries it", () => {
    expect(sourcingStateOf("submit_failed")).toBe("queued");
  });
});

describe("buildSupplierOptions", () => {
  it("marks AliExpress active when no CJ supplier is selected", () => {
    const opts = buildSupplierOptions(ali, [cj()], null, NOW);
    expect(opts.map((o) => [o.provider, o.active])).toEqual([["aliexpress", true], ["cj", false]]);
    expect(opts[0].totalUsd).toBe(7.5);
  });

  it("marks the selected CJ supplier active", () => {
    const opts = buildSupplierOptions(ali, [cj()], "s1", NOW);
    expect(opts[0].active).toBe(false);
    expect(opts[1]).toMatchObject({ active: true, totalUsd: 7, fromCountryCode: "US", stale: false });
  });

  it("shows stale CJ data as out of stock", () => {
    const old = cj({ lastCheckedAt: new Date("2026-10-20T00:00:00Z") });
    expect(buildSupplierOptions(ali, [old], null, NOW)[1]).toMatchObject({ stale: true, stockStatus: "out", stockQty: 0 });
  });

  it("shows CJ data with an error as out of stock", () => {
    const broken = cj({ lastError: "CJ varyant fiyatı okunamadı" });
    expect(buildSupplierOptions(ali, [broken], null, NOW)[1]).toMatchObject({ stale: true, stockStatus: "out" });
  });

  it("returns null total when the AliExpress cost is unknown", () => {
    expect(buildSupplierOptions({ ...ali, aliCostUsd: null }, [], null, NOW)[0].totalUsd).toBeNull();
  });
});
