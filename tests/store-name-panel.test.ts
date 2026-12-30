import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  session: null as null | { user: { id: string; email: string } },
  ebayFindMany: vi.fn(),
  orderFindMany: vi.fn(),
  orderGroupBy: vi.fn(),
  userFindUnique: vi.fn(),
  listingFindMany: vi.fn(),
  listingFindFirst: vi.fn(),
  listingCount: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ auth: async () => mocks.session }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    ebayAccount: { findMany: mocks.ebayFindMany },
    order: { findMany: mocks.orderFindMany, groupBy: mocks.orderGroupBy },
    user: { findUnique: mocks.userFindUnique },
    listing: { findMany: mocks.listingFindMany, findFirst: mocks.listingFindFirst, count: mocks.listingCount },
  },
}));

import { GET } from "@/app/api/shared-store/route";
import { SHARED_OWNER_IDS } from "@/lib/shared-store";
import { loadDashboardHome } from "@/lib/dashboard-home";

describe("mağaza adı panelde", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.ADMIN_EMAIL = "boss@x.com";
    mocks.session = { user: { id: "patron", email: "boss@x.com" } };
    mocks.ebayFindMany.mockResolvedValue([{ userId: SHARED_OWNER_IDS[0], ebayUserId: "i-abc", ebayUsername: "brightness_home" }]);
    mocks.orderFindMany.mockResolvedValue([]);
    mocks.orderGroupBy.mockResolvedValue([]);
    mocks.listingFindMany.mockResolvedValue([]);
    mocks.listingCount.mockResolvedValue(0);
    mocks.userFindUnique.mockResolvedValue({ uploadDailyLimit: 0 });
  });

  it("paylaşılan mağaza listesinde bilinen adı gösterir", async () => {
    const response = await GET(new NextRequest("http://x/api/shared-store"));
    expect((await response.json()).stores[0].name).toBe("brightness_home");
  });

  it("ana sayfada ödenmiş ve bekleyen siparişler listeye girer, bitmiş olanlar girmez", async () => {
    await loadDashboardHome("u");
    const statuses = mocks.orderFindMany.mock.calls[0][0].where.fulfillmentStatus.notIn as string[];
    expect(statuses).toContain("fulfilled");
    expect(statuses).toContain("cancelled");
    expect(statuses).not.toContain("verified");
    expect(statuses).not.toContain("pending");
  });
});
