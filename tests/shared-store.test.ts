import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const m = vi.hoisted(() => ({ session: null as null | { user: { id: string; email: string } }, findMany: vi.fn() }));
vi.mock("@/lib/auth", () => ({ auth: async () => m.session }));
vi.mock("@/lib/prisma", () => ({ prisma: { ebayAccount: { findMany: m.findMany } } }));

import { requireAdmin, requireAuth } from "@/lib/api-helpers";
import { SHARED_OWNER_IDS, SHARED_STORE_COOKIE } from "@/lib/shared-store";
import { GET, POST } from "@/app/api/shared-store/route";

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
});
