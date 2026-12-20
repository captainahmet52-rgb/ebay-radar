import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ findMany: vi.fn(), updateMany: vi.fn() }));

vi.mock("@/lib/prisma", () => ({ prisma: { product: { findMany: mocks.findMany, updateMany: mocks.updateMany } } }));
vi.mock("@/lib/queues", () => ({ pollProductQueue: { add: vi.fn() } }));
vi.mock("@/lib/scanner/agents", () => ({ recordWork: vi.fn() }));

import { leaseStockBatch } from "@/lib/scanner/stock";
import { RECOVERABLE_REASONS } from "@/lib/scanner/trackable";

beforeEach(() => {
  Object.values(mocks).forEach((m) => m.mockReset());
  mocks.findMany.mockResolvedValue([]);
});

describe("leaseStockBatch kapsamı (eski dispatch-polls ile aynı ürünler)", () => {
  it("yalnız aktif ve kurtarılabilir-duraklatılmış ürünler; ilan mağazası operasyonel olmalı", async () => {
    await leaseStockBatch({ id: "a1", market: "US" } as never, 10);
    const where = JSON.stringify(mocks.findMany.mock.calls[0][0].where);
    expect(where).toContain('"status":"active"');
    expect(where).toContain('"pauseReason":{"in":' + JSON.stringify(RECOVERABLE_REASONS) + "}");
    expect(where).toContain('"ebayAccount":{"isActive":true,"needsReauth":false}');
    expect(where).not.toContain("manual");
  });

  it("manuel duraklatma kurtarılabilir listede değil", () => {
    expect(RECOVERABLE_REASONS).not.toContain("manual");
    expect(RECOVERABLE_REASONS).toEqual(["out_of_stock", "low_stock", "price_spike", "floor", "stale"]);
  });
});
