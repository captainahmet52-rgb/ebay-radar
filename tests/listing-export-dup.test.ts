import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  listing: { findFirst: vi.fn(), findMany: vi.fn(), update: vi.fn() },
  order: { findMany: vi.fn() },
  ebayAccount: { findFirst: vi.fn() },
  importedListing: { findMany: vi.fn(), updateMany: vi.fn() },
  $queryRaw: vi.fn(),
  $transaction: vi.fn(),
}));
const ebay = vi.hoisted(() => ({ revise: vi.fn(), pause: vi.fn(), approve: vi.fn() }));

vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/api-helpers", () => ({ requireAuth: (h: unknown) => h }));
vi.mock("@/lib/ebay/oauth", () => ({ getValidToken: async () => "t" }));
vi.mock("@/lib/ebay/trading", () => ({ reviseInventoryStatus: ebay.revise }));
vi.mock("@/lib/ebay/inventory", () => ({ pauseListing: ebay.pause }));
vi.mock("@/lib/ebay/listing-import", () => ({ approveAndTrack: ebay.approve }));

import { closeDuplicates } from "@/lib/ebay/duplicates";
import { GET as ordersCsv } from "@/app/api/orders/export/route";
import { PUT as pause } from "@/app/api/listings/[id]/pause/route";
import { POST as csvMatch } from "@/app/api/ebay/imported-listings/csv/route";

const ctx = { userId: "u1", params: Promise.resolve({ id: "l1" }) };
const call = (h: unknown, req: Request) => (h as (r: Request, c: unknown) => Promise<Response>)(req, ctx);
const row = (id: string) => ({ id, ebayAccountId: "a1", ebayListingId: `item-${id}`, ebaySku: null, isLegacy: true, status: "active", ebayAccount: { marketplace: "EBAY_US" }, product: { asin: "B000000001" } });

beforeEach(() => {
  vi.resetAllMocks();
  ebay.revise.mockResolvedValue({ ok: true, ack: "Success", errors: [] });
});

describe("sipariş dışa aktarma", () => {
  it("yalnız kendi siparişi, alıcı bilgisi seçilmez", async () => {
    db.order.findMany.mockResolvedValue([]);
    const res = await call(ordersCsv, new Request("http://x/api?ebayAccountId=a9"));
    await res.text();
    const q = db.order.findMany.mock.calls[0][0];
    expect(q.where).toEqual({ userId: "u1", listing: { ebayAccountId: "a9" } });
    expect(JSON.stringify(q.select)).not.toMatch(/shipTo|buyerUsername|amazonTrackingNo/);
    expect(res.headers.get("Content-Disposition")).toMatch(/siparisler-\d{4}-\d\d-\d\d\.csv/);
  });
});

describe("çift ilan", () => {
  // Kilidi taklit eder: işlemler sırayla çalışır, kapanan ilan sonraki kilit sorgusunda görünmez
  function fakeStore(ids: string[]) {
    const open = new Set(ids);
    let queue: Promise<unknown> = Promise.resolve();
    db.listing.findFirst.mockResolvedValue({ ebayAccountId: "a1", productId: "p1" });
    db.$queryRaw.mockImplementation(async () => [...open].map((id) => ({ id })));
    db.listing.findMany.mockImplementation(async (q) =>
      q.where.id.in ? q.where.id.in.map(row) : [...open].filter((id) => !q.where.id.notIn.includes(id)).map(row));
    db.listing.update.mockImplementation(async (q) => void open.delete(q.where.id));
    db.$transaction.mockImplementation((fn) => (queue = queue.then(() => fn(db))));
    return open;
  }

  it("yarışta ikisi birden kapanmaz", async () => {
    const open = fakeStore(["l1", "l2"]);
    const [a, b] = await Promise.all([closeDuplicates("u1", "l1", ["l2"]), closeDuplicates("u1", "l2", ["l1"])]);
    expect([a.ok, b.ok]).toEqual([true, false]);
    expect([...open]).toEqual(["l1"]);
    expect(db.listing.update.mock.calls[0][0].data).toMatchObject({ status: "ended", endedReason: "duplicate", currentQty: 0 });
  });
  it("kalacak ilan kapatılacaklarda olamaz", async () => {
    fakeStore(["l1", "l2"]);
    expect((await closeDuplicates("u1", "l1", ["l1", "l2"])).ok).toBe(false);
    expect(ebay.revise).not.toHaveBeenCalled();
  });
  it("başkasının ilanı kapatılamaz", async () => {
    fakeStore(["l1", "l2"]);
    expect((await closeDuplicates("u1", "l1", ["yabanci"])).ok).toBe(false);
    db.listing.findFirst.mockResolvedValue(null);
    expect(await closeDuplicates("u1", "yabanci", ["l2"])).toMatchObject({ ok: false, status: 404 });
  });
  it("eBay hatasında DB değişmez", async () => {
    fakeStore(["l1", "l2"]);
    ebay.revise.mockResolvedValue({ ok: false, ack: "Failure", errors: ["x"] });
    expect(await closeDuplicates("u1", "l1", ["l2"])).toEqual({ ok: true, closed: [], failed: ["l2"] });
    expect(db.listing.update).not.toHaveBeenCalled();
  });
});

describe("ortak SKU", () => {
  type Over = Partial<{ isLegacy: boolean; ebayListingId: string; ebaySku: string | null }>;
  const close = async (keep: Over, target: Over) => {
    db.listing.findFirst.mockResolvedValue({ ebayAccountId: "a1", productId: "p1" });
    db.$queryRaw.mockResolvedValue([{ id: "k" }, { id: "t" }]);
    db.listing.findMany.mockImplementation(async (q) => [q.where.id.in ? { ...row("t"), isLegacy: false, ...target } : { ...row("k"), isLegacy: false, ...keep }]);
    db.$transaction.mockImplementation(async (fn) => fn(db));
    return closeDuplicates("u1", "k", ["t"]);
  };

  it("aynı SKU + aynı ilan no: eBay'e dokunmaz, yalnız DB", async () => {
    expect(await close({ ebayListingId: "9" }, { ebayListingId: "9" })).toMatchObject({ closed: ["t"], failed: [] });
    expect(ebay.pause).not.toHaveBeenCalled();
    expect(db.listing.update).toHaveBeenCalledTimes(1);
  });
  it("aynı SKU + farklı ilan no: failed, hiçbir şey değişmez", async () => {
    expect(await close({ ebaySku: "EBAY-B000000001" }, {})).toMatchObject({ closed: [], failed: ["t"] });
    expect(ebay.pause).not.toHaveBeenCalled();
    expect(db.listing.update).not.toHaveBeenCalled();
  });
  it("legacy hedef, legacy olmayan kalan, aynı ilan no: yalnız DB", async () => {
    expect(await close({ ebayListingId: "9" }, { ebayListingId: "9", isLegacy: true })).toMatchObject({ closed: ["t"] });
    expect(ebay.revise).not.toHaveBeenCalled();
  });
  it("farklı SKU: eBay'de adet 0", async () => {
    expect(await close({ ebaySku: "baska" }, {})).toMatchObject({ closed: ["t"] });
    expect(ebay.pause).toHaveBeenCalledWith("a1", "EBAY-B000000001");
  });
});

describe("legacy duraklatma", () => {
  it("Trading adet 0 gönderir", async () => {
    db.listing.findFirst.mockResolvedValue(row("l1"));
    db.listing.update.mockResolvedValue({});
    expect((await call(pause, new Request("http://x", { method: "PUT" }))).status).toBe(200);
    expect(ebay.revise).toHaveBeenCalledWith("t", "EBAY_US", "item-l1", null, 0);
    expect(ebay.pause).not.toHaveBeenCalled();
  });
  it("eBay hatasında 502, DB'ye yazmaz", async () => {
    db.listing.findFirst.mockResolvedValue(row("l1"));
    ebay.revise.mockRejectedValue(new Error("x"));
    expect((await call(pause, new Request("http://x", { method: "PUT" }))).status).toBe(502);
    expect(db.listing.update).not.toHaveBeenCalled();
  });
});

describe("CSV eşleştirme", () => {
  const post = () =>
    call(csvMatch, new Request("http://x", { method: "POST", body: JSON.stringify({ ebayAccountId: "a1", csv: "item id;asin\n100000000001;B000000001\n100000000002;B000000002\n100000000003;B000000003\n100000000004;B000000004" }) }));

  it("başkasının mağazası 404", async () => {
    db.ebayAccount.findFirst.mockResolvedValue(null);
    expect((await post()).status).toBe(404);
    expect(db.importedListing.findMany).not.toHaveBeenCalled();
  });
  it("sayaçlar; takipteki ilan değişmez", async () => {
    const il = (n: number, over: object) => ({ id: `i${n}`, ebayItemId: `10000000000${n}`, detectedAsin: null, matchStatus: "unmatched", trackingEnabled: false, linkedListingId: null, ...over });
    db.ebayAccount.findFirst.mockResolvedValue({ id: "a1" });
    db.importedListing.findMany.mockResolvedValue([il(1, {}), il(2, { trackingEnabled: true, detectedAsin: "B000000002" }), il(3, { trackingEnabled: true, detectedAsin: "B000000009" })]);
    db.importedListing.updateMany.mockResolvedValue({ count: 1 });
    ebay.approve.mockResolvedValue({ ok: true, productId: "p" });
    const { data } = await (await post()).json();
    expect(data).toMatchObject({ eslesen: 1, zatenVar: 1, farkli: 1, bulunamadi: 1, gecersiz: 0 });
    expect(db.importedListing.updateMany).toHaveBeenCalledTimes(1);
    expect(ebay.approve).toHaveBeenCalledWith("i1");
  });
});
