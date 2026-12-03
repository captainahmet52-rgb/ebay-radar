import { describe, it, expect } from "vitest";
import { matchScan, normalizeName, zip5, isAmazonTrackingUrl, type CandidateOrder, type ScannedOrder } from "@/lib/extension/scan-match";

const TRACK = "https://www.amazon.com/gp/your-account/ship-track?orderId=111-1234567-1234567";

const cand = (over: Partial<CandidateOrder> = {}): CandidateOrder => ({
  id: "o1",
  createdAt: new Date("2026-11-20T10:00:00Z"),
  amazonOrderId: null,
  asin: "B0ABCDEFGH",
  shipToName: "Jane O'Neil",
  shipToZip: "11701-1234",
  ...over,
});

const scan = (over: Partial<ScannedOrder> = {}): ScannedOrder => ({
  amazonOrderId: "111-1234567-1234567",
  orderedAt: "November 20, 2026",
  shipToName: "JANE ONEIL",
  addressLines: ["Jane O'Neil", "30 SOMERSET RD N", "AMITYVILLE, NY 11701", "United States"],
  trackingUrls: [TRACK],
  asins: ["B0ABCDEFGH"],
  ...over,
});

describe("helpers", () => {
  it("normalizes names and zips", () => {
    expect(normalizeName("Jané O'Neil")).toBe("janeoneil");
    expect(zip5("11701-1234")).toBe("11701");
    expect(zip5(null)).toBeNull();
  });

  it("only allows amazon tracking pages", () => {
    expect(isAmazonTrackingUrl(TRACK)).toBe(true);
    expect(isAmazonTrackingUrl("https://www.amazon.de/progress-tracker/package?x=1")).toBe(true);
    expect(isAmazonTrackingUrl("https://evil.com/gp/your-account/ship-track")).toBe(false);
    expect(isAmazonTrackingUrl("http://www.amazon.com/gp/your-account/ship-track")).toBe(false);
    expect(isAmazonTrackingUrl("https://www.amazon.com/gp/cart")).toBe(false);
  });
});

describe("matchScan", () => {
  it("links directly by known amazon order id", () => {
    const r = matchScan([scan({ shipToName: "someone else" })], [cand({ amazonOrderId: "111-1234567-1234567" })]);
    expect(r.links).toEqual([{ orderId: "o1", amazonOrderId: "111-1234567-1234567", isNew: false }]);
    expect(r.trackingTasks[0]).toMatchObject({ orderId: "o1", trackingUrl: TRACK });
  });

  it("links a manually placed order by asin + name + zip", () => {
    const r = matchScan([scan()], [cand()]);
    expect(r.links).toEqual([{ orderId: "o1", amazonOrderId: "111-1234567-1234567", isNew: true }]);
  });

  it("does not link on wrong zip, name or asin", () => {
    expect(matchScan([scan({ addressLines: ["X", "NY 90210"] })], [cand()]).links).toHaveLength(0);
    expect(matchScan([scan({ shipToName: "John Doe" })], [cand()]).links).toHaveLength(0);
    expect(matchScan([scan({ asins: ["B0ZZZZZZZZ"] })], [cand()]).links).toHaveLength(0);
  });

  it("does not link amazon orders placed well before the eBay sale", () => {
    expect(matchScan([scan({ orderedAt: "November 10, 2026" })], [cand()]).links).toHaveLength(0);
  });

  it("never links cancelled amazon orders", () => {
    expect(matchScan([scan({ cancelled: true })], [cand()]).links).toHaveLength(0);
  });

  it("reports ambiguity instead of guessing", () => {
    const r = matchScan([scan()], [cand({ id: "a" }), cand({ id: "b" })]);
    expect(r.links).toHaveLength(0);
    expect(r.ambiguous).toEqual(["111-1234567-1234567"]);
  });

  it("does not steal an amazon order that already belongs to another eBay order", () => {
    const r = matchScan([scan()], [cand({ id: "owner", amazonOrderId: "111-1234567-1234567", asin: "B0OTHER000" }), cand({ id: "other" })]);
    expect(r.links).toEqual([{ orderId: "owner", amazonOrderId: "111-1234567-1234567", isNew: false }]);
  });

  it("skips tracking task when no safe tracking url", () => {
    const r = matchScan([scan({ trackingUrls: ["https://evil.com/x"] })], [cand()]);
    expect(r.links).toHaveLength(1);
    expect(r.trackingTasks).toHaveLength(0);
  });
});
