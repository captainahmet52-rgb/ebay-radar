import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ session: null as null | { user: { id: string; email: string } }, findUnique: vi.fn(), update: vi.fn() }));

// next-auth vitest'te çözülmez; gerçek requireAdmin (ADMIN_EMAIL kontrolü) sahte oturumla çalışır
vi.mock("@/lib/auth", () => ({ auth: async () => m.session }));
vi.mock("@/lib/prisma", () => ({ prisma: { ebayAccount: { findUnique: m.findUnique, update: m.update } } }));

import { PATCH } from "@/app/api/admin/stores/[id]/depot-source/route";

const call = (body: unknown, id = "s1") =>
  PATCH(new Request("http://x/api", { method: "PATCH", body: JSON.stringify(body) }) as never, { params: Promise.resolve({ id }) });

beforeEach(() => {
  vi.clearAllMocks();
  process.env.ADMIN_EMAIL = "boss@x.com";
  m.session = { user: { id: "u1", email: "boss@x.com" } };
  m.findUnique.mockResolvedValue({ id: "s1" });
  m.update.mockResolvedValue({});
});

describe("PATCH /api/admin/stores/:id/depot-source", () => {
  it("admin değilse 403, hiçbir şey yazılmaz", async () => {
    m.session = { user: { id: "u2", email: "musteri@x.com" } };
    expect((await call({ depotSource: "prime" })).status).toBe(403);
    expect(m.update).not.toHaveBeenCalled();
  });
  it("oturum yoksa 401", async () => {
    m.session = null;
    expect((await call({ depotSource: "prime" })).status).toBe(401);
    expect(m.update).not.toHaveBeenCalled();
  });
  it("geçersiz değer 400", async () => {
    for (const body of [{ depotSource: "hepsi" }, { depotSource: "" }, {}, null]) {
      expect((await call(body)).status).toBe(400);
    }
    expect(m.update).not.toHaveBeenCalled();
  });
  it("mağaza yoksa 404", async () => {
    m.findUnique.mockResolvedValue(null);
    expect((await call({ depotSource: "normal" })).status).toBe(404);
    expect(m.update).not.toHaveBeenCalled();
  });
  it("başarıda yalnız depotSource yazılır", async () => {
    const r = await call({ depotSource: "normal" });
    expect(r.status).toBe(200);
    expect(m.update).toHaveBeenCalledWith({ where: { id: "s1" }, data: { depotSource: "normal" } });
  });
});
