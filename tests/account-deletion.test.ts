import { beforeEach, describe, expect, it, vi } from "vitest";
import bcrypt from "bcryptjs";

/* eslint-disable @typescript-eslint/no-explicit-any */
const m = vi.hoisted(() => {
  const model = () => ({ count: vi.fn(), findMany: vi.fn(), deleteMany: vi.fn(), updateMany: vi.fn(), aggregate: vi.fn() });
  return {
    session: vi.fn(),
    limit: vi.fn(),
    kaptan: vi.fn(),
    unlink: vi.fn(),
    notify: vi.fn(),
    prisma: {
      user: { findUnique: vi.fn(), findUniqueOrThrow: vi.fn(), delete: vi.fn() },
      account: { findFirst: vi.fn() },
      order: model(), amazonOrder: model(), shopifyOrder: model(), etsySupplierOrder: model(), listing: model(),
      etsyProduct: model(), etsyPhotoProduct: model(), creditTransaction: model(), etsyShopOrder: model(),
      etsyExtensionPing: model(), etsyExtensionKey: model(), etsyRankTarget: model(), etsyRadarResearch: model(),
      adminNotification: model(), salesLead: model(), supplierSourcingRequest: model(), partnerCommission: model(),
      ebayTrialHistory: model(), amazonTrialHistory: model(),
      $transaction: vi.fn(),
    } as any,
  };
});
vi.mock("@/lib/prisma", () => ({ prisma: m.prisma }));
vi.mock("@/lib/auth", () => ({ auth: m.session }));
vi.mock("@/lib/rate-limit", () => ({ rateLimitAsync: m.limit }));
vi.mock("@/lib/kaptan/access", () => ({ kaptanRoleOf: m.kaptan }));
vi.mock("@/lib/admin-notify", () => ({ createIfNotDuplicate: m.notify }));
vi.mock("node:fs/promises", async (orig) => ({ ...(await orig<typeof import("node:fs/promises")>()), unlink: m.unlink }));

import { DELETE, GET } from "@/app/api/user/account/route";

const HASH = bcrypt.hashSync("dogru-sifre", 4);
const FILE = "11111111-2222-3333-4444-555555555555.png";
const ctx = { params: Promise.resolve({}) };
const del = (body: unknown) =>
  DELETE(new Request("http://localhost/api/user/account", { method: "DELETE", body: JSON.stringify(body) }) as any, ctx);
const user = (extra = {}) => ({ role: "user", isAffiliate: false, creditBalanceUsd: 1.5, email: "me@example.com", passwordHash: HASH, etsyProfileId: "p1", ...extra });

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  m.session.mockResolvedValue({ user: { id: "u1", plan: "free" } });
  m.limit.mockResolvedValue({ allowed: true });
  m.kaptan.mockResolvedValue(null);
  m.unlink.mockResolvedValue(undefined);
  m.notify.mockResolvedValue(true);
  m.prisma.user.findUnique.mockResolvedValue(user());
  m.prisma.account.findFirst.mockResolvedValue(null);
  m.prisma.user.findUniqueOrThrow.mockResolvedValue(user());
  for (const k of ["order", "amazonOrder", "shopifyOrder", "etsySupplierOrder", "listing"]) m.prisma[k].count.mockResolvedValue(0);
  m.prisma.etsyProduct.findMany.mockResolvedValue([
    { images: [`https://leanautomation.pro/api/etsy/media/${FILE}`, "https://baska.site/a.png", "https://x/api/etsy/media/../../gizli.png"], etsyListingId: "123" },
  ]);
  m.prisma.etsyPhotoProduct.findMany.mockResolvedValue([]);
  m.prisma.creditTransaction.aggregate.mockResolvedValue({ _sum: { amountUsd: 10 } });
  m.prisma.$transaction.mockImplementation((ops: Promise<unknown>[]) => Promise.all(ops));
});

const expectNothingDeleted = () => {
  expect(m.prisma.$transaction).not.toHaveBeenCalled();
  expect(m.prisma.user.delete).not.toHaveBeenCalled();
  expect(m.unlink).not.toHaveBeenCalled();
};

describe("hesabımı sil", () => {
  it("giriş yoksa 401 döner, silmez", async () => {
    m.session.mockResolvedValue(null);
    expect((await del({ password: "dogru-sifre" })).status).toBe(401);
    expectNothingDeleted();
  });

  it.each([[{}, 400], [{ password: "yanlis" }, 403]])("şifre eksik ya da yanlışsa silmez (%j)", async (body, status) => {
    expect((await del(body)).status).toBe(status);
    expectNothingDeleted();
  });

  it("çok denemede 429 döner, silmez", async () => {
    m.limit.mockResolvedValue({ allowed: false });
    expect((await del({ password: "dogru-sifre" })).status).toBe(429);
    expectNothingDeleted();
  });

  it.each(["order", "amazonOrder", "shopifyOrder", "etsySupplierOrder"])("açık sipariş varsa silmez (%s)", async (table) => {
    m.prisma[table].count.mockResolvedValue(1);
    const res = await del({ password: "dogru-sifre" });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toContain("Kargolanmamış 1 sipariş");
    expectNothingDeleted();
  });

  it.each([["kaptan", "operator", {}], ["tedarikçi", null, { role: "supplier" }], ["partner", null, { isAffiliate: true }]])(
    "%s hesabı buradan silinmez", async (_n, kaptan, extra) => {
      m.kaptan.mockResolvedValue(kaptan);
      m.prisma.user.findUnique.mockResolvedValue(user(extra));
      expect((await del({ password: "dogru-sifre" })).status).toBe(409);
      expectNothingDeleted();
    });

  it("doğru şifreyle yalnız bu kullanıcının verisini ve kendi görsel dosyasını siler", async () => {
    expect((await del({ password: "dogru-sifre" })).status).toBe(200);
    expect(m.prisma.user.delete).toHaveBeenCalledWith({ where: { id: "u1" } });
    expect(m.prisma.etsyShopOrder.deleteMany).toHaveBeenCalledWith({ where: { etsyProfileId: "p1" } });
    expect(m.prisma.salesLead.deleteMany).toHaveBeenCalledWith({ where: { sourceUserId: "u1" } });
    expect(m.prisma.etsyRankTarget.deleteMany).toHaveBeenCalledWith({ where: { own: true, listingId: { in: ["123"] } } });
    expect(m.unlink).toHaveBeenCalledTimes(1);
    expect(m.unlink.mock.calls[0][0]).toContain(FILE);
    expect(JSON.stringify(m.notify.mock.calls)).not.toContain("u1");
  });

  it("Google hesabını eşleşen e-postayla siler", async () => {
    m.prisma.account.findFirst.mockResolvedValue({ id: "a1" });
    expect((await del({ email: " ME@EXAMPLE.COM " })).status).toBe(200);
  });

  it("Google hesabında eşleşmeyen e-postayı reddeder", async () => {
    m.prisma.account.findFirst.mockResolvedValue({ id: "a1" });
    const res = await del({ email: "other@example.com" });
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe("E-posta eşleşmiyor");
    expectNothingDeleted();
  });

  it("Google hesabında şifre gövdesini reddeder", async () => {
    m.prisma.account.findFirst.mockResolvedValue({ id: "a1" });
    expect((await del({ password: "dogru-sifre" })).status).toBe(400);
    expectNothingDeleted();
  });

  it("Etsy kimliği yoksa Etsy tablolarına hiç dokunmaz", async () => {
    m.prisma.user.findUniqueOrThrow.mockResolvedValue(user({ etsyProfileId: null }));
    expect((await del({ password: "dogru-sifre" })).status).toBe(200);
    for (const k of ["etsyShopOrder", "etsyExtensionPing", "etsyExtensionKey"]) expect(m.prisma[k].deleteMany).not.toHaveBeenCalled();
  });

  it("veritabanı hatasında 500 döner ve dosyalara dokunmaz", async () => {
    m.prisma.$transaction.mockRejectedValue(new Error("db"));
    expect((await del({ password: "dogru-sifre" })).status).toBe(500);
    expect(m.unlink).not.toHaveBeenCalled();
  });

  it("GET engelleri ve açık ilan sayısını gösterir", async () => {
    m.prisma.listing.count.mockResolvedValue(7);
    const res = await GET(new Request("http://localhost/api/user/account") as any, ctx);
    expect((await res.json()).data).toEqual({ staff: false, openOrders: 0, activeListings: 7, balanceUsd: 1.5, confirmWith: "password" });
  });
});
