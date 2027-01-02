import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const m = vi.hoisted(() => ({ session: null as null | { user: { id: string; email: string } }, findMany: vi.fn(), etsyFindMany: vi.fn(), etsyProductFindMany: vi.fn(), etsyShopOrderFindMany: vi.fn(), etsyStoreCreate: vi.fn(), issueExtensionKey: vi.fn(), userFindUnique: vi.fn() }));
vi.mock("@/lib/auth", () => ({ auth: async () => m.session }));
vi.mock("@/lib/prisma", () => ({ prisma: { ebayAccount: { findMany: m.findMany }, etsyStore: { findMany: m.etsyFindMany, create: m.etsyStoreCreate }, etsyProduct: { findMany: m.etsyProductFindMany, count: vi.fn().mockResolvedValue(0) }, etsyShopOrder: { findMany: m.etsyShopOrderFindMany, count: vi.fn().mockResolvedValue(0) }, etsyProductType: { findMany: vi.fn().mockResolvedValue([]) }, user: { findUnique: m.userFindUnique } } }));
vi.mock("@/lib/etsy/quota", () => ({ etsyQuota: vi.fn().mockResolvedValue({}) }));
vi.mock("@/lib/etsy/extension-sync", () => ({ extensionStatus: vi.fn().mockResolvedValue({}), issueExtensionKey: m.issueExtensionKey, extensionKeyInfo: vi.fn(), extensionUpdateFor: vi.fn() }));
vi.mock("@/lib/rate-limit", () => ({ rateLimitAsync: vi.fn().mockResolvedValue({ allowed: true }) }));
vi.mock("@/lib/shiptomore", () => ({ isShipToMoreConfigured: vi.fn().mockReturnValue(false) }));

import { requireAdmin, requireAuth } from "@/lib/api-helpers";
import { SHARED_OWNER_IDS, SHARED_STORE_COOKIE } from "@/lib/shared-store";
import { GET, POST } from "@/app/api/shared-store/route";
import { GET as etsyOverview } from "@/app/api/etsy/overview/route";
import { POST as etsyStoresPost } from "@/app/api/etsy/stores/route";
import { GET as shopOrdersGet } from "@/app/api/etsy/shop-orders/route";
import { POST as extensionKeyPost } from "@/app/api/etsy/extension-key/route";

const OWNER = SHARED_OWNER_IDS[0];
const ctx = { params: Promise.resolve({}) };
const req = (path: string, { method = "GET", viewing = OWNER as string | null, body = undefined as unknown } = {}) =>
  new NextRequest(`http://x${path}`, {
    method,
    headers: viewing ? { cookie: `${SHARED_STORE_COOKIE}=${viewing}` } : {},
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const whoAmI = async (_r: NextRequest, c: { userId: string }) => NextResponse.json({ userId: c.userId });
const seller = requireAuth(whoAmI);
const seen = async (r: NextRequest) => (await (await seller(r, ctx)).json()).userId;

beforeEach(() => {
  vi.clearAllMocks();
  process.env.ADMIN_EMAIL = "boss@x.com";
  m.session = { user: { id: "patron", email: "boss@x.com" } };
  m.findMany.mockResolvedValue([{ userId: OWNER, ebayUserId: "magaza" }]);
  m.etsyFindMany.mockResolvedValue([{ userId: OWNER, name: "Etsy" }]);
  m.etsyProductFindMany.mockResolvedValue([]);
  m.etsyShopOrderFindMany.mockResolvedValue([]);
  m.userFindUnique.mockResolvedValue({ etsyProfileId: "etsy-profile" });
});

describe("paylaşılan Etsy mağazası", () => {
  it("yönetici bakarken Etsy özeti sahibin verisini okur", async () => {
    m.etsyFindMany.mockResolvedValueOnce([]);
    expect((await etsyOverview(req("/api/etsy/overview"), ctx)).status).toBe(200);
    expect(m.etsyFindMany.mock.calls[0][0].where.userId).toBe(OWNER);
    expect(m.etsyProductFindMany.mock.calls[0][0].where.userId).toBe(OWNER);
  });

  it("bakarken Etsy siparişleri sahibin Etsy kimliğiyle gelir", async () => {
    expect((await shopOrdersGet(req("/api/etsy/shop-orders"), ctx)).status).toBe(200);
    expect(m.userFindUnique.mock.calls[0][0].where).toEqual({ id: OWNER });
    expect(m.etsyShopOrderFindMany.mock.calls[0][0].where.etsyProfileId).toBe("etsy-profile");
  });

  it("bakarken Etsy mağazası eklenmez, eklenti anahtarı üretilmez", async () => {
    expect((await etsyStoresPost(req("/api/etsy/stores", { method: "POST", body: {} }), ctx)).status).toBe(403);
    expect((await extensionKeyPost(req("/api/etsy/extension-key", { method: "POST" }), ctx)).status).toBe(403);
    expect(m.etsyStoreCreate).not.toHaveBeenCalled();
    expect(m.issueExtensionKey).not.toHaveBeenCalled();
  });
});

describe("paylaşılan mağaza", () => {
  it("yönetici bakarken okuma mağaza sahibinin verisiyle çalışır", async () => {
    expect(await seen(req("/api/listings"))).toBe(OWNER);
    expect(await seen(req("/api/listings", { viewing: null }))).toBe("patron");
  });

  it("yönetici olmayan çerezi elle koysa da yalnız kendi verisini görür", async () => {
    m.session = { user: { id: "musteri", email: "musteri@x.com" } };
    expect(await seen(req("/api/listings"))).toBe("musteri");
  });

  it("izin vermeyen müşterinin hesabı açılamaz", async () => {
    expect(await seen(req("/api/listings", { viewing: "baska-musteri" }))).toBe("patron");
    expect((await POST(req("/api/shared-store", { method: "POST", body: { ownerId: "baska-musteri" } }), ctx)).status).toBe(400);
  });

  it("bakarken hiçbir yazma, mağaza bağlama ya da eklenti anahtarı okuma geçmez", async () => {
    for (const method of ["POST", "PATCH", "PUT", "DELETE"]) expect((await seller(req("/api/listings", { method }), ctx)).status).toBe(403);
    for (const path of ["/api/ebay/connect", "/api/extension/token"]) expect((await seller(req(path), ctx)).status).toBe(403);
  });

  it("diğer paneller ve yönetici işleri kendi kimliğiyle sürer", async () => {
    expect(await seen(req("/api/shopify/orders", { method: "POST" }))).toBe("patron");
    expect(await seen(req("/api/etsy/overview"))).toBe(OWNER);
    for (const method of ["POST", "PATCH", "PUT", "DELETE"]) {
      expect((await seller(req("/api/etsy/stores", { method }), ctx)).status).toBe(403);
    }
    const res = await requireAdmin(whoAmI)(req("/api/admin/user-stores", { method: "PATCH" }), ctx);
    expect((await res.json()).userId).toBe("patron");
  });

  it("liste yalnız yöneticiye döner; açma ve kapama çerezi yazar", async () => {
    expect(await (await GET(req("/api/shared-store"))).json()).toEqual({ stores: [{ ownerId: OWNER, name: "magaza" }], viewing: OWNER });
    const open = await POST(req("/api/shared-store", { method: "POST", viewing: null, body: { ownerId: OWNER } }), ctx);
    expect(open.cookies.get(SHARED_STORE_COOKIE)).toMatchObject({ value: OWNER, httpOnly: true });
    const close = await POST(req("/api/shared-store", { method: "POST", body: { ownerId: null } }), ctx);
    expect(close.cookies.get(SHARED_STORE_COOKIE)?.value).toBe("");
    m.session = { user: { id: "musteri", email: "musteri@x.com" } };
    expect(await (await GET(req("/api/shared-store"))).json()).toEqual({ stores: [], viewing: null });
  });

  it("Etsy mağaza listesi yalnız yöneticiye döner", async () => {
    expect(await (await GET(req("/api/shared-store?panel=etsy"))).json()).toEqual({ stores: [{ ownerId: OWNER, name: "Etsy" }], viewing: OWNER });
    m.session = { user: { id: "musteri", email: "musteri@x.com" } };
    expect(await (await GET(req("/api/shared-store?panel=etsy"))).json()).toEqual({ stores: [], viewing: null });
    expect(await seen(req("/api/etsy/overview"))).toBe("musteri");
  });
});
