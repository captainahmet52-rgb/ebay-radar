import { beforeEach, describe, expect, it, vi } from "vitest";
import { EBAY_MARKETPLACES } from "@/lib/ebay-markets";

const db = vi.hoisted(() => ({
  userRivalStore: { findMany: vi.fn(), create: vi.fn(), deleteMany: vi.fn(), groupBy: vi.fn() },
  ebayAccount: { findFirst: vi.fn(), findMany: vi.fn() },
  depotProduct: { findMany: vi.fn(), createMany: vi.fn(), update: vi.fn() },
  userBlockedBrand: { findMany: vi.fn() },
  blockedBrand: { findMany: vi.fn() },
  listing: { findMany: vi.fn() },
  product: { findMany: vi.fn() },
  $queryRaw: vi.fn(),
  $executeRaw: vi.fn(),
  $transaction: vi.fn(),
}));
const ebay = vi.hoisted(() => ({ getApplicationToken: vi.fn(), rateLimit: vi.fn() }));
vi.mock("@/lib/ebay/oauth", () => ({ getApplicationToken: ebay.getApplicationToken }));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: ebay.rateLimit }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/api-helpers", () => ({
  requireCron: (h: (req: unknown) => unknown) => (req: unknown) => h(req),
  requireAuth: (h: (req: unknown, ctx: unknown) => unknown) => (req: unknown, ctx: { params?: unknown } = {}) =>
    h(req, { userId: "u1", plan: "free", params: ctx.params }),
}));

import { normalizeSeller, parseItemId } from "@/lib/rival-stores";
import { POST as add } from "@/app/api/rival-stores/route";
import { DELETE as remove } from "@/app/api/rival-stores/[id]/route";
import { GET as products } from "@/app/api/rival-stores/products/route";
import { GET as exportCsv } from "@/app/api/rival-stores/export/route";
import { POST as intake } from "@/app/api/depot/intake/route";
import { fetchStoreCandidates, type CandidateContext } from "@/lib/ebay/upload-candidates";

const json = (body: unknown) => new Request("http://x", { method: "POST", body: JSON.stringify(body) }) as never;

beforeEach(() => {
  vi.resetAllMocks();
  db.userRivalStore.findMany.mockResolvedValue([]);
  db.depotProduct.findMany.mockResolvedValue([]);
  db.listing.findMany.mockResolvedValue([]);
  db.product.findMany.mockResolvedValue([]);
  db.userBlockedBrand.findMany.mockResolvedValue([]);
  db.blockedBrand.findMany.mockResolvedValue([]);
  db.$queryRaw.mockResolvedValue([]);
  db.$transaction.mockImplementation(async (fn: (tx: typeof db) => unknown) => fn(db));
  ebay.getApplicationToken.mockResolvedValue("tok");
  ebay.rateLimit.mockReturnValue({ allowed: true, retryAfterSeconds: 0 });
});

describe("normalizeSeller", () => {
  it.each([
    ["  Best_Deals-99 ", "best_deals-99"],
    ["https://www.ebay.com/usr/Abc.Shop?x=1", "abc.shop"],
    ["ebay.com/sch/abc/m.html", "abc"],
    ["https://www.ebay.com/sch/i.html?_ssn=Abc", "abc"],
  ])("%s → %s", (input, seller) => expect(normalizeSeller(input)).toEqual({ seller }));

  it.each(["ebay.com/str/abc", "https://evil.com/usr/abc", "https://ebay.com.evil.com/usr/abc", "ebay.com", "a b", "x".repeat(65), "", "ebay.com/sch/i.html"])(
    "%s reddedilir",
    (input) => expect(normalizeSeller(input)).toHaveProperty("error")
  );
});

describe("ekle / sil", () => {
  it("10 mağaza doluyken 409, kilit alınır, kayıt yok", async () => {
    db.userRivalStore.findMany.mockResolvedValue(Array.from({ length: 10 }, (_, i) => ({ sellerId: `s${i}` })));
    expect((await add(json({ seller: "new" }), {} as never)).status).toBe(409);
    expect(db.$executeRaw).toHaveBeenCalledTimes(1);
    expect(db.userRivalStore.create).not.toHaveBeenCalled();
  });
  it("kendi mağazasını ekleyemez", async () => {
    db.ebayAccount.findFirst.mockResolvedValue({ id: "a1" });
    expect((await add(json({ seller: "mine" }), {} as never)).status).toBe(400);
    expect(db.$transaction).not.toHaveBeenCalled();
  });
  it("küçük harfle kaydeder", async () => {
    db.userRivalStore.create.mockResolvedValue({ id: "r1" });
    expect((await add(json({ seller: "Rival" }), {} as never)).status).toBe(201);
    expect(db.userRivalStore.create.mock.calls[0][0].data).toEqual({ userId: "u1", sellerId: "rival", marketplace: "EBAY_US" });
  });
  it("silme yalnız sahibinin kaydına; başkasınınki 404", async () => {
    db.userRivalStore.deleteMany.mockResolvedValue({ count: 0 });
    const res = await remove({} as never, { params: Promise.resolve({ id: "r9" }) });
    expect(res.status).toBe(404);
    expect(db.userRivalStore.deleteMany).toHaveBeenCalledWith({ where: { id: "r9", userId: "u1" } });
  });
});

describe("depo erişimi", () => {
  const req = { nextUrl: new URL("http://x") } as never;
  it.each([
    ["mağaza yok", []],
    ["süresi bitmiş", [{ trialEndsAt: new Date("2020-01-01"), paidUntil: null }]],
  ])("%s → ürünler ve CSV 403", async (_name, stores) => {
    db.ebayAccount.findMany.mockResolvedValue(stores);
    expect((await products(req, {} as never)).status).toBe(403);
    expect((await exportCsv(req, {} as never)).status).toBe(403);
    expect(db.depotProduct.findMany).not.toHaveBeenCalled();
    expect(db.ebayAccount.findMany.mock.calls[0][0].where).toEqual({ userId: "u1", isActive: true });
  });
  it("paketi süren mağaza → 200", async () => {
    db.ebayAccount.findMany.mockResolvedValue([{ trialEndsAt: null, paidUntil: new Date("2099-01-01") }]);
    expect((await products(req, {} as never)).status).toBe(200);
    expect((await exportCsv(req, {} as never)).status).toBe(200);
  });
});

describe("intake sourceSeller", () => {
  it("parti içi aynı ASIN'in iki satıcısı da eklenir; geçersiz satıcı düşer", async () => {
    const res = await intake(
      json({
        products: [
          { asin: "B000000001", soldCount: 1, sourceSeller: "Alpha" },
          { asin: "B000000001", soldCount: 2, sourceSeller: "beta" },
          { asin: "B000000002", soldCount: 1, sourceSeller: "https://x/y" },
        ],
      })
    );
    expect(await res.json()).toMatchObject({ created: 2, skipped: 0 });
    expect(db.$executeRaw.mock.calls.map((c) => c.slice(1, 4))).toEqual([
      ["alpha", "US", ["B000000001"]],
      ["beta", "US", ["B000000001"]],
    ]);
    expect(db.depotProduct.createMany.mock.calls[0][0].data[0]).not.toHaveProperty("sourceSellers");
  });
  it("alan gelmezse satıcılara dokunulmaz", async () => {
    await intake(json({ products: [{ asin: "B000000001", soldCount: 1 }] }));
    expect(db.$executeRaw).not.toHaveBeenCalled();
  });
});

describe("aday sırası", () => {
  const ctx: CandidateContext = {
    market: "US", minAmazon: 1, maxAmazon: 500, soldWithinDays: null, userId: "u1", now: new Date("2026-12-27T00:00:00Z"),
    pricing: { marketplace: EBAY_MARKETPLACES.EBAY_US, commission: 0.136, margin: 0.2, extraRate: 0, extraSourceFixed: 0, ebayPerSource: 1 },
  };
  const profile = {
    uploadCategories: [], ebayPriceMin: null, ebayPriceMax: null, uploadPriceStrategy: "mixed",
    depotSource: "prime", priorityKeyword: null as string | null, priorityUntil: null as Date | null,
  };
  const run = async (p = profile, c = ctx) => {
    db.depotProduct.findMany.mockClear();
    await fetchStoreCandidates({ profile: p, ctx: c, need: 3, exclude: new Set(), storeId: "s1" });
    return db.depotProduct.findMany.mock.calls.map((x) => x[0]);
  };

  it("rakipsiz kullanıcıda sorgular kullanıcısız hâlle birebir aynı", async () => {
    expect(await run()).toEqual(await run(profile, { ...ctx, userId: undefined }));
  });
  it("önce tema+rakip, tema, rakip, kalan; Prime kuralı hepsinde", async () => {
    db.userRivalStore.findMany.mockResolvedValue([{ sellerId: "alpha" }]);
    const calls = await run({ ...profile, priorityKeyword: "lamp", priorityUntil: new Date("2027-01-01") });
    expect(calls.map((c) => [Boolean(c.where.title), c.where.sourceSellers?.hasSome ?? null])).toEqual([
      [true, ["alpha"]], [true, null], [false, ["alpha"]], [false, null],
    ]);
    for (const c of calls) expect(c.where.AND).toEqual([{ isPrime: true }]);
  });
});

describe("ilan linkiyle ekleme", () => {
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
  const fetchMock = vi.fn();
  const post = (seller: string) => add(json({ seller }), {} as never);
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    db.userRivalStore.create.mockImplementation(async (a: { data: { sellerId: string } }) => ({ id: "r1", sellerId: a.data.sellerId }));
  });

  it.each([
    "123456789012",
    "https://www.ebay.com/itm/123456789012",
    "ebay.com/itm/Some-Title/123456789012?hash=item1&var=2",
    "https://m.ebay.com/itm/123456789012/",
  ])("%s → ilan no", (input) => expect(parseItemId(input)).toBe("123456789012"));

  it.each(["https://evil.com/itm/123456789012", "https://ebay.com.evil.com/itm/123456789012", "ebay.com/itm/abc", "ebay.com/usr/123456789012"])(
    "%s ilan sayılmaz",
    (input) => expect(parseItemId(input)).toBeNull()
  );

  it("satıcıyı bulur; istek adresi yalnız ilan no'dan kurulur", async () => {
    fetchMock.mockResolvedValue(reply(200, { seller: { username: "Rival_Shop" } }));
    const res = await post("https://www.ebay.com/itm/x/123456789012?a=b");
    expect(res.status).toBe(201);
    expect((await res.json()).data.sellerId).toBe("rival_shop");
    expect(fetchMock.mock.calls[0][0]).toBe("https://api.ebay.com/buy/browse/v1/item/get_item_by_legacy_id?legacy_item_id=123456789012");
  });
  it("varyasyonlu ilan: item group'tan satıcı", async () => {
    fetchMock
      .mockResolvedValueOnce(reply(400, { errors: [{ errorId: 11006 }] }))
      .mockResolvedValueOnce(reply(200, { items: [{ seller: { username: "Varshop" } }] }));
    expect((await (await post("123456789012")).json()).data.sellerId).toBe("varshop");
    expect(fetchMock.mock.calls[1][0]).toContain("get_items_by_item_group?item_group_id=123456789012");
  });
  it.each([
    [404, 404],
    [500, 502],
    [400, 502],
  ])("eBay %i → %i, kayıt yok", async (ebayStatus, status) => {
    fetchMock.mockResolvedValue(reply(ebayStatus, {}));
    expect((await post("123456789012")).status).toBe(status);
    expect(db.userRivalStore.create).not.toHaveBeenCalled();
  });
  it("zaman aşımı → 502", async () => {
    fetchMock.mockRejectedValue(new DOMException("timeout", "TimeoutError"));
    expect((await post("123456789012")).status).toBe(502);
  });
  it("liste doluyken 409, eBay çağrısı yok", async () => {
    db.userRivalStore.findMany.mockResolvedValue(Array.from({ length: 10 }, (_, i) => ({ sellerId: `s${i}` })));
    expect((await post("123456789012")).status).toBe(409);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("hız sınırı → 429, eBay çağrısı yok", async () => {
    ebay.rateLimit.mockReturnValue({ allowed: false, retryAfterSeconds: 60 });
    expect((await post("123456789012")).status).toBe(429);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("kötü host 400; düz satıcı adında eBay çağrısı yok", async () => {
    expect((await post("evil.com/itm/123456789012")).status).toBe(400);
    expect((await post("plainseller")).status).toBe(201);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(ebay.rateLimit).not.toHaveBeenCalled();
  });
});
