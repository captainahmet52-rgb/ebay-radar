import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  session: { user: { id: "user-1" } } as null | { user: { id: string } },
  aggregate: vi.fn(),
  count: vi.fn(),
  findMany: vi.fn(),
  listingCount: vi.fn(),
  ebayCount: vi.fn(),
  userFindUnique: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ auth: async () => mocks.session }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    order: { aggregate: mocks.aggregate, count: mocks.count, findMany: mocks.findMany },
    listing: { count: mocks.listingCount },
    ebayAccount: { count: mocks.ebayCount },
    user: { findUnique: mocks.userFindUnique },
  },
}));

import { GET } from "@/app/api/orders/stats/route";

describe("sipariş istatistiklerinde bekleyen kâr", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.session = { user: { id: "user-1" } };
    mocks.aggregate.mockImplementation(({ where }: { where: { fulfillmentStatus: string | { notIn: string[] } } }) =>
      Promise.resolve({ _sum: { netProfit: typeof where.fulfillmentStatus === "object" ? 11.68 : 0 } }),
    );
    mocks.count.mockImplementation(({ where }: { where: { fulfillmentStatus?: string | { notIn: string[] } } }) =>
      Promise.resolve(where.fulfillmentStatus && typeof where.fulfillmentStatus === "object" ? 1 : 0),
    );
    mocks.findMany.mockResolvedValue([]);
    mocks.listingCount.mockResolvedValue(0);
    mocks.ebayCount.mockResolvedValue(0);
    mocks.userFindUnique.mockResolvedValue(null);
  });

  it("notIn filtresindeki kârı bekleyen kâr sayar, tamamlanan kâra katmaz", async () => {
    const response = await GET(new NextRequest("http://x/api/orders/stats"), { params: Promise.resolve({}) });
    const data = await response.json();
    expect(data.totalProfit).toBe(0);
    expect(data.waitingProfit).toBe(11.68);
    expect(data.pendingOrders).toBe(1);
    expect(mocks.count.mock.calls.some(([arg]) => arg.where.fulfillmentStatus?.notIn)).toBe(true);
  });
});
