import { beforeEach, describe, expect, it, vi } from "vitest";

const { db, apifyFetch, getRunState } = vi.hoisted(() => ({
  apifyFetch: vi.fn(), getRunState: vi.fn(),
  db: {
    etsyRadarMatch: { findMany: vi.fn(), updateMany: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
    etsyRadarMatchItem: { deleteMany: vi.fn(), createMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/competitor-ads/apify", () => ({ apifyFetch, getRunState }));

import { advance1688, start1688, toMatchItems } from "@/lib/etsy/radar-apify";

const rows = Array.from({ length: 11 }, (_, i) => ({ id: `m${i}`, query: `keyword ${i}`, apifyRunId: null, requestedAt: new Date() }));
const result = (searchKeyword: string, offerId: string) => ({ searchKeyword, offerId, title: `Title ${offerId}` });

beforeEach(() => {
  vi.resetAllMocks();
  db.etsyRadarMatch.findMany.mockResolvedValue([]);
  db.etsyRadarMatch.updateMany.mockResolvedValue({ count: 1 });
  db.etsyRadarMatch.findUnique.mockResolvedValue({ id: "m0" });
  db.etsyRadarMatchItem.deleteMany.mockReturnValue({ op: "delete" });
  db.etsyRadarMatchItem.createMany.mockImplementation((args) => ({ op: "create", args }));
  db.etsyRadarMatch.update.mockImplementation((args) => ({ op: "update", args }));
  db.$transaction.mockImplementation(async (ops) => Promise.all(ops.map(async (op: Promise<unknown>) => op)));
});

describe("Etsy radar Apify", () => {
  it("starts 11 1688 phrases with bounded settings and saves the run id", async () => {
    db.etsyRadarMatch.findMany.mockResolvedValue(rows);
    apifyFetch.mockResolvedValue({ data: { id: "run-1" } });
    await start1688("research");
    const [path, init] = apifyFetch.mock.calls[0];
    const url = new URL(path, "https://example.test");
    expect(url.searchParams.get("maxTotalChargeUsd")).toBe("0.55");
    expect(url.searchParams.get("timeout")).toBe("180");
    expect(JSON.parse(init.body)).toEqual({ keywords: rows.map((row) => row.query), maxItemsPerKeyword: 50, maxItems: 550, excludeAds: true });
    expect(db.etsyRadarMatch.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { apifyRunId: "run-1" } }));
  });

  it("marks rows failed when the run cannot start", async () => {
    db.etsyRadarMatch.findMany.mockResolvedValue(rows);
    vi.spyOn(console, "error").mockImplementation(() => {});
    apifyFetch.mockRejectedValue(new Error("APIFY_TOKEN eksik."));
    await expect(start1688("research")).resolves.toBeUndefined();
    expect(db.etsyRadarMatch.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "failed" }) }));
  });

  it("does not fetch when there are no pending rows", async () => {
    await start1688("research");
    expect(apifyFetch).not.toHaveBeenCalled();
  });

  it("leaves RUNNING runs untouched", async () => {
    db.etsyRadarMatch.findMany.mockResolvedValue([{ ...rows[0], apifyRunId: "run-1" }]);
    getRunState.mockResolvedValue({ kind: "running" });
    await advance1688(["research"]);
    expect(db.etsyRadarMatch.updateMany).not.toHaveBeenCalled();
    expect(db.etsyRadarMatchItem.createMany).not.toHaveBeenCalled();
  });

  it("routes SUCCEEDED results by searchKeyword and fails empty phrases", async () => {
    db.etsyRadarMatch.findMany.mockResolvedValue(rows.slice(0, 2).map((row) => ({ ...row, apifyRunId: "run-1" })));
    getRunState.mockResolvedValue({ kind: "finished", datasetId: "dataset" });
    apifyFetch.mockResolvedValue([result("keyword 0", "123456"), result("keyword 0", "123457")]);
    await advance1688(["research"]);
    expect(db.etsyRadarMatchItem.createMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.arrayContaining([expect.objectContaining({ matchId: "m0", productId: "123456" })]) }));
    expect(db.etsyRadarMatchItem.createMany.mock.calls[0][0].data).toHaveLength(2);
    expect(db.etsyRadarMatchItem.createMany).toHaveBeenCalledTimes(1);
    expect(db.etsyRadarMatch.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "m1" }, data: expect.objectContaining({ status: "failed" }) }));
  });

  it("does not save when ownership claim count is zero", async () => {
    db.etsyRadarMatch.findMany.mockResolvedValue([{ ...rows[0], apifyRunId: "run-1" }]);
    getRunState.mockResolvedValue({ kind: "finished", datasetId: "dataset" });
    apifyFetch.mockResolvedValue([result("keyword 0", "123456")]);
    db.etsyRadarMatch.updateMany.mockResolvedValue({ count: 0 });
    await advance1688(["research"]);
    expect(db.etsyRadarMatchItem.createMany).not.toHaveBeenCalled();
    expect(db.etsyRadarMatch.update).not.toHaveBeenCalled();
  });

  it("keeps rows pending when the dataset request fails", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    db.etsyRadarMatch.findMany.mockResolvedValue([{ ...rows[0], apifyRunId: "run-1" }]);
    getRunState.mockResolvedValue({ kind: "finished", datasetId: "dataset" });
    apifyFetch.mockRejectedValue(new Error("dataset unavailable"));
    await expect(advance1688(["research"])).resolves.toBeUndefined();
    expect(db.etsyRadarMatch.updateMany).not.toHaveBeenCalled();
  });

  it("fails a stale null run id after three minutes but leaves a one minute row alone", async () => {
    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now);
    db.etsyRadarMatch.findMany.mockResolvedValue([
      { ...rows[0], requestedAt: new Date(now - 180_000) },
      { ...rows[1], requestedAt: new Date(now - 60_000) },
    ]);
    await advance1688(["research"]);
    expect(db.etsyRadarMatch.updateMany).toHaveBeenCalledTimes(1);
    expect(db.etsyRadarMatch.updateMany.mock.calls[0][0].where.id.in).toEqual(["m0"]);
  });

  it("filters malformed rows and caps valid match items at 60", () => {
    const items = toMatchItems([
      { offerId: "123456", title: "error", errorCode: "bad" },
      { offerId: "bad", title: "bad id" },
      { offerId: "123457", title: "   " },
      { offerId: "123458", title: "No price", imageUrl: "https://invalid.test/x", soldCount: 1.5 },
      ...Array.from({ length: 70 }, (_, i) => ({ offerId: String(200000 + i), title: `Valid ${i}` })),
    ]);
    expect(items).toHaveLength(60);
    expect(items[0]).toMatchObject({ productId: "123458", price: null, currency: null, imageUrl: null, soldCount: null });
  });
});
