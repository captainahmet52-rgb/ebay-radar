import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({ aggregate: vi.fn(), groupBy: vi.fn(), findMany: vi.fn() }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn().mockResolvedValue({ user: { id: "u1", plan: "starter" } }) }));
vi.mock("@/lib/ebay/oauth", () => ({ OAUTH_SCOPE_VERSION: 2 }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  listing: { aggregate: mocks.aggregate, groupBy: mocks.groupBy },
  ebayAccount: { findMany: mocks.findMany },
} }));

import { GET } from "@/app/api/listings/traffic/route";

describe("trafik kapsamı", () => {
  it("verisi olmayan mağazayı sayar ve sebebini söyler", async () => {
    mocks.aggregate.mockResolvedValue({ _sum: { impressions30d: 10, views30d: 1, sales30d: 0 }, _max: { trafficAt: null } });
    mocks.groupBy.mockResolvedValue([
      { ebayAccountId: "a", _count: { _all: 103, trafficAt: 102 } },
      { ebayAccountId: "b", _count: { _all: 30, trafficAt: 0 } },
    ]);
    mocks.findMany.mockResolvedValue([{
      id: "b", ebayUserId: "magaza", marketplace: "EBAY_US", isActive: true, oauthScopeVersion: 1,
      rotationLastRunAt: null, rotationLastResult: null,
    }]);
    const res = await GET(new NextRequest("http://localhost/api/listings/traffic"), { params: Promise.resolve({}) });
    const { data } = await res.json();
    expect(data).toMatchObject({ listingsWithData: 102, activeListings: 133 });
    expect(data.storesWithoutData).toEqual([
      { id: "b", name: "magaza (EBAY_US)", activeListings: 30, reason: expect.stringContaining("yeniden bağla") },
    ]);
    expect(mocks.findMany.mock.calls[0][0].where).toEqual({ userId: "u1", id: { in: ["b"] } });
  });
});
