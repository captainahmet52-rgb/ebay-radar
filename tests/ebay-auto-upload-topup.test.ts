import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  users: vi.fn(), user: vi.fn(), accounts: vi.fn(), groups: vi.fn(), count: vi.fn(), logFind: vi.fn(), logCreate: vi.fn(),
  candidates: vi.fn(), queueAdd: vi.fn(), listingCreate: vi.fn(), productUpsert: vi.fn(),
}));
vi.mock("bullmq", () => ({ Worker: class { constructor(_n: string, _p: unknown) {} on() { return this; } } }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  user: { findMany: m.users, findUnique: m.user }, ebayAccount: { findMany: m.accounts, update: vi.fn() },
  listing: { groupBy: m.groups, count: m.count, create: m.listingCreate }, product: { upsert: m.productUpsert },
  autoUploadLog: { findFirst: m.logFind, create: m.logCreate },
} }));
vi.mock("@/lib/queues", () => ({ pollProductQueue: { add: m.queueAdd } }));
vi.mock("@/lib/ebay/upload-candidates", () => ({ fetchStoreCandidates: m.candidates, resolvePricingParams: vi.fn().mockResolvedValue({}), }));
vi.mock("@/lib/store-access", () => ({ storeAccessState: () => "paid", STORE_TRIAL_PRODUCT_LIMIT: 50 }));
vi.mock("@/lib/ebay/selling-limits", () => ({ notifyLimitReachedOncePerDay: vi.fn() }));
vi.mock("@/lib/listing-health/rotated-asins", () => ({ recentlyRotatedAsins: vi.fn().mockResolvedValue([]) }));
vi.mock("@/lib/ebay/store-cap", () => ({ isProductOpenForStore: vi.fn().mockResolvedValue(true), maxStoresPerProduct: vi.fn(() => 5) }));

import { processEbayAutoUpload } from "../worker/jobs/ebay-auto-upload";
import { DROPPED_BEFORE_PUBLISH_WHERE } from "@/lib/ebay/upload-plan";

const user = {
  id: "u1", autoUploadEnabled: true, uploadDailyLimit: 15, uploadEbaySite: "EBAY_US", uploadSourceMarket: "US",
  uploadMinAmazonPrice: 1, uploadMaxAmazonPrice: 500, uploadMaxDeliveryDays: null, uploadSoldWithinDays: null,
  uploadProfitMarginPct: 20, uploadQuantity: 1,
};
const account = {
  id: "a1", userId: "u1", isActive: true, needsReauth: false, marketplace: "EBAY_US", productLimit: 100,
  dailyUploadLimit: 15, recommendedDailyUpload: null, uploadCategories: [], uploadApprovalMode: "auto", shieldMode: "normal",
  sellingLimitQty: null, sellingLimitAmount: null, sellingLimitQtyLeft: null, sellingLimitAmountLeft: null,
  autoIncreaseEnabled: false,
};
const product = (id: number) => ({ id: `p${id}`, asin: `ASIN${id}`, title: `Product ${id}`, imageUrl: null,
  category: "Other", amazonMarket: "US", amazonPrice: 10, ebayFeeRate: 0.136, ebayPrice: 20 });
const run = () => processEbayAutoUpload({ data: {}, log: vi.fn() } as never);
function configure(dropped: number, todayCount = 0, candidates = 0, lastAt = new Date("2026-12-31T10:00:00Z")) {
  m.users.mockResolvedValue([{ id: "u1", uploadSchedule: "daily", uploadScheduleHour: 9 }]);
  m.logFind.mockResolvedValue({ ranAt: lastAt });
  m.groups.mockImplementation(async (arg) => {
    if (arg.by[0] === "userId") return dropped ? [{ userId: "u1", _count: { _all: dropped } }] : [];
    if (arg.where.createdAt) return [{ ebayAccountId: "a1", _count: { _all: todayCount } }];
    return [{ ebayAccountId: "a1", _count: { _all: 0 }, _sum: { currentQty: 0 }, _avg: { currentPrice: null } }];
  });
  m.user.mockResolvedValue(user);
  m.accounts.mockResolvedValue([account]);
  m.count.mockResolvedValue(0);
  m.candidates.mockImplementation(async ({ need }) => ({ candidates: Array.from({ length: Math.min(need, candidates) }, (_, i) => product(i + 1)) }));
  m.productUpsert.mockImplementation(async ({ where }) => ({ id: `p-${where.asin}` }));
  m.listingCreate.mockResolvedValue({}); m.queueAdd.mockResolvedValue({}); m.logCreate.mockResolvedValue({});
}

describe("eBay auto-upload top-up", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-31T15:00:00Z"));
  });
  afterEach(() => vi.useRealTimers());

  it("defines dropped listings by unpublished id and paused/error state", () => {
    expect(DROPPED_BEFORE_PUBLISH_WHERE).toEqual({ ebayListingId: null, OR: [{ status: "paused" }, { lastEbayError: { not: null } }] });
  });

  it("counts today's listings by store while excluding dropped listings", async () => {
    configure(1);
    await run();
    const todayQuery = m.groups.mock.calls.find(([arg]) => arg.by[0] === "ebayAccountId" && arg.where.createdAt)?.[0];
    expect(todayQuery).toMatchObject({ by: ["ebayAccountId"], where: { NOT: DROPPED_BEFORE_PUBLISH_WHERE } });
  });

  it("replaces two dropped listings when 13 valid listings were uploaded today", async () => {
    configure(2, 13, 2);
    await run();
    expect(m.candidates).toHaveBeenCalledWith(expect.objectContaining({ need: 2 }));
    expect(m.listingCreate).toHaveBeenCalledTimes(2);
    expect(m.queueAdd).toHaveBeenCalledTimes(2);
    expect(m.logCreate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ errorMessage: expect.stringMatching(/^Tamamlama:/) }) }));
  });

  it("does not create listings or a log when today's quota is full", async () => {
    configure(2, 15, 2);
    await run();
    expect(m.listingCreate).not.toHaveBeenCalled();
    expect(m.logCreate).not.toHaveBeenCalled();
  });

  it("does not create a log when there are no candidates", async () => {
    configure(2, 13, 0);
    await run();
    expect(m.logCreate).not.toHaveBeenCalled();
  });

  it("skips store lookup when there are no dropped rows or more than 30", async () => {
    for (const dropped of [0, 31]) {
      vi.clearAllMocks(); configure(dropped);
      await run();
      expect(m.accounts).not.toHaveBeenCalled();
    }
  });

  it("tops up when exactly 30 listings dropped today", async () => {
    configure(30);
    await run();
    expect(m.accounts).toHaveBeenCalledTimes(1);
  });

  it("does not top up if the last run was yesterday and scheduled time has not arrived", async () => {
    vi.setSystemTime(new Date("2026-12-31T04:00:00Z"));
    configure(2, 0, 2, new Date("2026-12-30T10:00:00Z"));
    await run();
    expect(m.accounts).not.toHaveBeenCalled();
  });

  it("continues processing the second user after the first throws", async () => {
    vi.setSystemTime(new Date("2026-12-31T15:00:00Z"));
    m.users.mockResolvedValue([
      { id: "u1", uploadSchedule: "daily", uploadScheduleHour: 9 },
      { id: "u2", uploadSchedule: "daily", uploadScheduleHour: 9 },
    ]);
    m.logFind.mockResolvedValue({ ranAt: new Date("2026-12-31T06:00:00Z") });
    m.groups.mockImplementation(async (arg) => arg.by[0] === "userId"
      ? [{ userId: "u1", _count: { _all: 2 } }, { userId: "u2", _count: { _all: 2 } }]
      : []);
    m.user.mockRejectedValueOnce(new Error("broken")).mockResolvedValueOnce({ ...user, id: "u2" });
    await run();
    expect(m.user).toHaveBeenCalledTimes(2);
    expect(m.user).toHaveBeenNthCalledWith(2, expect.objectContaining({ where: { id: "u2" } }));
    expect(m.accounts).toHaveBeenCalled();
  });

  it.each(["manual", "every_2h"])("does not top up on %s schedule after a recent run", async (schedule) => {
    vi.setSystemTime(new Date("2026-12-31T14:30:00Z"));
    m.users.mockResolvedValue([{ id: "u1", uploadSchedule: schedule, uploadScheduleHour: 9 }]);
    m.logFind.mockResolvedValue({ ranAt: new Date("2026-12-31T14:30:00Z") });
    m.groups.mockResolvedValue([{ userId: "u1", _count: { _all: 2 } }]);
    m.user.mockResolvedValue(user);
    await run();
    expect(m.accounts).not.toHaveBeenCalled();
  });
});
