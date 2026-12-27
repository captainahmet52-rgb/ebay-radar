import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  page: vi.fn(), ended: vi.fn(), findMany: vi.fn(), updateMany: vi.fn(), eventUpdate: vi.fn(), release: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    ebayAccount: { findUnique: vi.fn().mockResolvedValue({ marketplace: "EBAY_US" }) },
    listing: { findMany: m.findMany, updateMany: m.updateMany },
    listingEvent: { update: m.eventUpdate },
  },
}));
vi.mock("@/lib/ebay/oauth", () => ({ getValidToken: vi.fn().mockResolvedValue("t") }));
vi.mock("@/lib/ebay/trading", () => ({ fetchActiveListingsPage: m.page, fetchItemEnded: m.ended }));
vi.mock("@/lib/queues", () => ({ ebayListingRecheckQueue: { add: vi.fn() } }));
vi.mock("@/lib/rate-limit", () => ({ releaseOnce: m.release }));

import { runListingRecheck, VERIFY_MAX } from "@/lib/ebay/listing-recheck";
import { parseGetItemEnded } from "@/lib/ebay/trading-parser";

const page = (ids: string[], totalEntries: number | null, totalPages: number | null = 1, ack = "Success") => ({
  ack, listings: ids.map((ebayItemId) => ({ ebayItemId })), totalEntries, totalPages, errors: [],
});
const rows = (ids: string[]) => ids.map((ebayListingId, i) => ({ id: `l${i}`, ebayListingId }));
const run = () => runListingRecheck({ ebayAccountId: "a1", eventId: "e1" });

beforeEach(() => {
  vi.clearAllMocks();
  m.findMany.mockResolvedValue(rows(["1", "2"]));
  m.updateMany.mockResolvedValue({ count: 1 });
  m.ended.mockResolvedValue(true);
});

describe("eBay listesi tam okunamadıysa hiçbir ilan kapanmaz, hak geri verilir", () => {
  it.each([
    ["sayfa hatası", () => m.page.mockResolvedValueOnce(page(["1"], 2, 2)).mockRejectedValueOnce(new Error("500"))],
    ["Ack Failure", () => m.page.mockResolvedValue(page([], 0, 1, "Failure"))],
    ["toplam bilinmiyor", () => m.page.mockResolvedValue(page(["1"], null))],
    ["sayfa sayısı yok", () => m.page.mockResolvedValue(page(["1"], 1, null))],
    ["benzersiz sayı az", () => m.page.mockResolvedValueOnce(page(["1"], 2, 2)).mockResolvedValueOnce(page(["1"], 2, 2))],
  ])("%s", async (_name, arrange) => {
    arrange();
    await run();
    expect(m.updateMany).not.toHaveBeenCalled();
    expect(m.ended).not.toHaveBeenCalled();
    expect(m.release).toHaveBeenCalledWith("recheck-listings:a1");
    expect(m.eventUpdate.mock.calls[0][0].data.newValue).toBe(-1);
  });
});

describe("aday GetItem ile doğrulanır", () => {
  beforeEach(() => m.page.mockResolvedValue(page(["1"], 1)));

  it("bitmiş → koşullu kapatır (aynı ItemID'li tüm satırlar), hak geri verilmez", async () => {
    m.findMany.mockResolvedValue(rows(["1", "2", "2"]));
    m.updateMany.mockResolvedValue({ count: 2 });
    await run();
    expect(m.ended).toHaveBeenCalledTimes(1);
    expect(m.updateMany.mock.calls[0][0]).toMatchObject({
      where: { ebayAccountId: "a1", ebayListingId: { in: ["2"] }, status: { in: ["active", "paused"] } },
      data: { status: "ended", endedReason: "ebay_removed", currentQty: 0 },
    });
    expect(m.eventUpdate.mock.calls[0][0].data.newValue).toBe(2);
    expect(m.release).not.toHaveBeenCalled();
  });

  it.each([["Active", () => m.ended.mockResolvedValue(false)], ["hata", () => m.ended.mockRejectedValue(new Error("timeout"))]])(
    "%s → dokunulmaz",
    async (_n, arrange) => {
      arrange();
      await run();
      expect(m.updateMany).not.toHaveBeenCalled();
    }
  );

  it("en çok VERIFY_MAX doğrulanır, kalan mesajda söylenir", async () => {
    m.findMany.mockResolvedValue(rows(Array.from({ length: VERIFY_MAX + 7 }, (_, i) => `x${i}`)));
    m.ended.mockResolvedValue(false);
    await run();
    expect(m.ended).toHaveBeenCalledTimes(VERIFY_MAX);
    expect(m.eventUpdate.mock.calls[0][0].data.detail).toContain("7 ilan");
  });
});

describe("parseGetItemEnded", () => {
  const ok = (s: string) => `<GetItemResponse><Ack>Success</Ack><Item><SellingStatus><ListingStatus>${s}</ListingStatus></SellingStatus></Item></GetItemResponse>`;
  const fail = (c: string) => `<GetItemResponse><Ack>Failure</Ack><Errors><ErrorCode>${c}</ErrorCode><LongMessage>x</LongMessage></Errors></GetItemResponse>`;
  it.each([[ok("Completed"), true], [ok("Ended"), true], [fail("17"), true], [ok("Active"), false], [fail("931"), false], [fail("170"), false], ["<html>", false]])(
    "%s → %s",
    (xml, expected) => expect(parseGetItemEnded(xml)).toBe(expected)
  );
});
