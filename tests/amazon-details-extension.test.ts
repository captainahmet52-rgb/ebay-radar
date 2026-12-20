import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  productFind: vi.fn(),
  productUpdate: vi.fn(),
  scanFind: vi.fn(),
  enqueue: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    product: { findUnique: mocks.productFind, update: mocks.productUpdate },
    scanRequest: { findUnique: mocks.scanFind },
  },
}));
vi.mock("@/lib/scanner/requests", () => ({ enqueueRequests: mocks.enqueue }));

import { detailsFromProductResult, ensureAmazonDetails } from "@/lib/amazon-details";

const GOOD = {
  page_ok: true,
  redirected: false,
  notFound: false,
  brand: "Acme",
  bullet_points: ["Quiet motor for everyday use", "Rechargeable 4000mAh battery"],
  details: { Brand: "Acme", Color: "Black", "Mfr Part Number": "AC-100", "Customer Reviews": "4.5 stars", Note: "Hello See more" },
  images: ["https://m.media-amazon.com/images/I/a._AC_US40_.jpg", "https://m.media-amazon.com/images/I/b.jpg"],
  upc: "012345678905",
};

describe("detailsFromProductResult", () => {
  it("eklenti sonucunu AmazonDetails'e çevirir (tablo → specs, 'See more' ile bitenler atılır, görseller hi-res)", () => {
    const d = detailsFromProductResult(GOOD)!;
    expect(d.brand).toBe("Acme");
    expect(d.bullets).toHaveLength(2);
    expect(d.specs).toMatchObject({ Brand: "Acme", Color: "Black", "Mfr Part Number": "AC-100", UPC: "012345678905" });
    expect(d.specs["Customer Reviews"]).toBeUndefined();
    expect(d.specs.Note).toBeUndefined();
    expect(d.images[0]).toBe("https://m.media-amazon.com/images/I/a._AC_SL1500_.jpg");
  });

  it.each([
    ["page_ok=false", { ...GOOD, page_ok: false }],
    ["notFound", { ...GOOD, notFound: true }],
    ["redirected (farklı varyasyon)", { ...GOOD, redirected: true }],
    ["işe yarar veri yok", { page_ok: true, details: { Color: "Black" } }],
    ["null", null],
    ["metin", "x"],
  ])("%s → null", (_n, input) => {
    expect(detailsFromProductResult(input)).toBeNull();
  });

  it("yalnız görsel varsa yine kullanılabilir", () => {
    const d = detailsFromProductResult({ page_ok: true, images: ["https://m.media-amazon.com/images/I/a.jpg"] });
    expect(d?.images).toHaveLength(1);
  });
});

describe("ensureAmazonDetails", () => {
  const log = vi.fn();
  beforeEach(() => {
    Object.values(mocks).forEach((m) => m.mockReset());
    log.mockReset();
    mocks.productFind.mockResolvedValue({ asin: "b0test0001", amazonMarket: "UK", amazonDetails: null });
    mocks.productUpdate.mockResolvedValue({});
    mocks.enqueue.mockResolvedValue({ queued: 1, total: 1 });
  });

  it("kayıtlı veri varsa onu döner, kuyruğa bakmaz", async () => {
    mocks.productFind.mockResolvedValue({ asin: "B0TEST0001", amazonMarket: "US", amazonDetails: { brand: "X", bullets: [], specs: {}, images: [] } });
    expect((await ensureAmazonDetails("p1", log)) as { brand: string }).toMatchObject({ brand: "X" });
    expect(mocks.scanFind).not.toHaveBeenCalled();
  });

  it("satır yok → 'listing' kaynağıyla sıraya alır, pending döner", async () => {
    mocks.scanFind.mockResolvedValue(null);
    expect(await ensureAmazonDetails("p1", log)).toBe("pending");
    expect(mocks.enqueue).toHaveBeenCalledWith("product", "UK", ["B0TEST0001"], "listing");
  });

  it("done + kullanılabilir → Product'a kaydeder ve döner", async () => {
    mocks.scanFind.mockResolvedValue({ status: "done", result: GOOD, createdAt: new Date() });
    const d = await ensureAmazonDetails("p1", log);
    expect(d).toMatchObject({ brand: "Acme" });
    expect(mocks.productUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "p1" }, data: expect.objectContaining({ amazonDetails: expect.objectContaining({ brand: "Acme" }) }) })
    );
    expect(mocks.enqueue).not.toHaveBeenCalled();
  });

  it("done ama kullanılamaz (redirect) → log + null, yeniden sıraya almaz", async () => {
    mocks.scanFind.mockResolvedValue({ status: "done", result: { ...GOOD, redirected: true }, createdAt: new Date() });
    expect(await ensureAmazonDetails("p1", log)).toBeNull();
    expect(log).toHaveBeenCalled();
    expect(mocks.enqueue).not.toHaveBeenCalled();
  });

  it("failed → log + null", async () => {
    mocks.scanFind.mockResolvedValue({ status: "failed", result: null, createdAt: new Date() });
    expect(await ensureAmazonDetails("p1", log)).toBeNull();
    expect(log).toHaveBeenCalled();
  });

  it.each(["pending", "leased"])("%s ve taze → pending (önceliği yükseltir)", async (status) => {
    mocks.scanFind.mockResolvedValue({ status, result: null, createdAt: new Date(Date.now() - 10 * 60_000) });
    expect(await ensureAmazonDetails("p1", log)).toBe("pending");
    expect(mocks.enqueue).toHaveBeenCalledWith("product", "UK", ["B0TEST0001"], "listing");
  });

  it("3 saatten eski bekleyen satır → log + null (ilan zayıf içerikle devam eder)", async () => {
    mocks.scanFind.mockResolvedValue({ status: "pending", result: null, createdAt: new Date(Date.now() - 4 * 3600_000) });
    expect(await ensureAmazonDetails("p1", log)).toBeNull();
    expect(log).toHaveBeenCalled();
  });
});
