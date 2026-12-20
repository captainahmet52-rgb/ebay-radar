import { beforeEach, describe, expect, it, vi } from "vitest";
import { MIN_SOLD_COUNT } from "@/lib/depot-intake";

type Processor = (job: { data: { userId?: string }; log: (m: string) => Promise<void> }) => Promise<void>;
let processor: Processor | null = null;

vi.mock("bullmq", () => ({
  Worker: class {
    constructor(_name: string, p: Processor) {
      processor = p;
    }
    on() {
      return this;
    }
  },
}));

const depotFindMany = vi.fn();
const userFindMany = vi.fn();
const distCount = vi.fn();
const distCreateMany = vi.fn();

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findMany: (...a: unknown[]) => userFindMany(...a) },
    productDistribution: {
      count: (...a: unknown[]) => distCount(...a),
      createMany: (...a: unknown[]) => distCreateMany(...a),
    },
    depotProduct: { findMany: (...a: unknown[]) => depotFindMany(...a) },
  },
}));

import { createDistributeProductsWorker } from "../worker/jobs/distribute-products";

beforeEach(() => {
  depotFindMany.mockReset();
  userFindMany.mockResolvedValue([{ id: "u1", productLimit: 30 }]);
  distCount.mockResolvedValue(0);
  distCreateMany.mockResolvedValue({ count: 0 });
  depotFindMany.mockResolvedValue([]);
  createDistributeProductsWorker({} as never);
});

describe("distribute-products: satış kanıtı kapısı", () => {
  it("depo sorgusu soldCount >= MIN_SOLD_COUNT şartını taşır", async () => {
    await processor!({ data: {}, log: async () => {} });
    expect(depotFindMany).toHaveBeenCalledTimes(1);
    const where = depotFindMany.mock.calls[0][0].where as Record<string, unknown>;
    expect(where.soldCount).toEqual({ gte: MIN_SOLD_COUNT });
    expect(where.status).toBe("active");
    expect(where.distributions).toEqual({ none: {} });
  });

  it("ülke bazlı depo: kullanıcıya yalnız kendi kaynak pazarının ürünü verilir", async () => {
    userFindMany.mockResolvedValue([{ id: "u1", productLimit: 30, uploadSourceMarket: "UK" }]);
    await processor!({ data: {}, log: async () => {} });
    expect(depotFindMany.mock.calls[0][0].where.amazonMarket).toBe("UK");
  });
});
