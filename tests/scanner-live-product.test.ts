import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ scanFind: vi.fn(), enqueue: vi.fn() }));

vi.mock("@/lib/prisma", () => ({ prisma: { scanRequest: { findUnique: mocks.scanFind } } }));
vi.mock("@/lib/scanner/requests", () => ({ enqueueRequests: mocks.enqueue }));

import {
  AmazonDataPendingError,
  AmazonDataUnreadableError,
  planLiveWait,
  readLiveAmazonProduct,
  requestFreshAmazonReading,
} from "@/lib/scanner/live-product";

const ASIN = "B0LIVE0001";
const since = new Date("2026-12-20T10:00:00Z");
const after = new Date("2026-12-20T10:05:00Z");
const before = new Date("2026-12-20T09:00:00Z");
const opts = { since, source: "order" };

const page = (over: Record<string, unknown> = {}) => ({
  page_ok: true,
  redirected: false,
  final_asin: ASIN,
  title: "Desk Fan",
  price: 19.99,
  price_text: "$19.99",
  buybox_present: true,
  see_all_buying_options: false,
  availability_text: "In Stock",
  prime: true,
  images: ["https://m.media-amazon.com/images/I/a.jpg"],
  ...over,
});
const done = (result: unknown, doneAt = after) => ({ status: "done", result, doneAt });

beforeEach(() => {
  mocks.scanFind.mockReset();
  mocks.enqueue.mockReset();
  mocks.enqueue.mockResolvedValue({ queued: 1, total: 1 });
});

describe("readLiveAmazonProduct", () => {
  it("since sonrası okunmuş sayfadan stok/fiyatı normalleştirir (stok yorumu normalizeExtensionStock'ta)", async () => {
    mocks.scanFind.mockResolvedValue(done(page()));
    const r = await readLiveAmazonProduct(ASIN, "US", opts);
    expect(r).toMatchObject({ asin: ASIN, title: "Desk Fan", price: 19.99, stockStatus: "in_stock", isPrime: true });
    expect(mocks.enqueue).not.toHaveBeenCalled();
  });

  it("gerçek 404 → out", async () => {
    mocks.scanFind.mockResolvedValue(done({ page_ok: false, notFound: true, page_note: "404" }));
    const r = await readLiveAmazonProduct(ASIN, "US", opts);
    expect(r.stockStatus).toBe("out");
  });

  it("satır yok → freshAfter=since ile sıraya alır, Pending fırlatır", async () => {
    mocks.scanFind.mockResolvedValue(null);
    await expect(readLiveAmazonProduct(ASIN, "UK", opts)).rejects.toBeInstanceOf(AmazonDataPendingError);
    expect(mocks.enqueue).toHaveBeenCalledWith("product", "UK", [ASIN], "order", { freshAfter: since });
  });

  it("since'ten ESKİ done satır kullanılmaz → yeniden sıraya alınır + Pending", async () => {
    mocks.scanFind.mockResolvedValue(done(page(), before));
    await expect(readLiveAmazonProduct(ASIN, "US", opts)).rejects.toBeInstanceOf(AmazonDataPendingError);
    expect(mocks.enqueue).toHaveBeenCalledTimes(1);
  });

  it.each(["pending", "leased", "failed"])("%s satır → Pending", async (status) => {
    mocks.scanFind.mockResolvedValue({ status, result: null, doneAt: null });
    await expect(readLiveAmazonProduct(ASIN, "US", opts)).rejects.toBeInstanceOf(AmazonDataPendingError);
  });

  it.each([
    ["redirected", page({ redirected: true })],
    ["final_asin farklı", page({ final_asin: "B0OTHER001" })],
    ["page_ok=false (404 değil)", { page_ok: false, notFound: false, page_note: "no_product_title" }],
    ["stok bilinmiyor + fiyat yok", page({ price: null, price_text: null, buybox_present: false, see_all_buying_options: false, availability_text: null })],
    ["bozuk veri", "x"],
  ])("%s → Unreadable (asla veri dönmez)", async (_n, result) => {
    mocks.scanFind.mockResolvedValue(done(result));
    await expect(readLiveAmazonProduct(ASIN, "US", opts)).rejects.toBeInstanceOf(AmazonDataUnreadableError);
  });

  it("buy-box yok, 'diğer satıcılar' var → out (oversell koruması)", async () => {
    mocks.scanFind.mockResolvedValue(done(page({ buybox_present: false, see_all_buying_options: true, price_text: "$9.99", availability_text: null })));
    const r = await readLiveAmazonProduct(ASIN, "US", opts);
    expect(r.stockStatus).toBe("out");
    expect(r.price).toBeNull();
  });
});

describe("requestFreshAmazonReading", () => {
  it("şimdiden eski her sonucu geçersiz kılacak şekilde sıraya alır", async () => {
    await requestFreshAmazonReading(ASIN, "US", "order");
    const [, , , source, o] = mocks.enqueue.mock.calls[0];
    expect(source).toBe("order");
    expect(o.freshAfter).toBeInstanceOf(Date);
  });
});

describe("planLiveWait", () => {
  const policy = { maxWaits: 360, notifyAt: 30 };
  it("sayaç artar; bildirim yalnız eşikte bir kez", () => {
    expect(planLiveWait(0, policy)).toEqual({ giveUp: false, notify: false, waits: 1 });
    expect(planLiveWait(29, policy)).toEqual({ giveUp: false, notify: true, waits: 30 });
    expect(planLiveWait(30, policy)).toEqual({ giveUp: false, notify: false, waits: 31 });
  });
  it("limit dolunca vazgeçer", () => {
    expect(planLiveWait(359, policy)).toMatchObject({ giveUp: true });
  });
  it("notifyAt yoksa hiç bildirmez", () => {
    expect(planLiveWait(5, { maxWaits: 10 }).notify).toBe(false);
  });
});
