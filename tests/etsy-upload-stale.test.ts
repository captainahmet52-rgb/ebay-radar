import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), gate: vi.fn(), findFirst: vi.fn(), update: vi.fn(), updateMany: vi.fn() }));
vi.mock("@/lib/auth", () => ({ auth: mocks.auth }));
vi.mock("@/lib/etsy/extension-route", () => ({ extensionGate: mocks.gate }));
vi.mock("@/lib/etsy/serialize", () => ({ etsyProductView: (row: unknown) => row }));
vi.mock("@/lib/prisma", () => ({ prisma: { etsyProduct: {
  findFirst: mocks.findFirst, update: mocks.update, updateMany: mocks.updateMany,
} } }));

import { PATCH as ownerPatch } from "@/app/api/etsy/products/[id]/route";
import { PATCH as extensionPatch } from "@/app/api/etsy/extension/products/[id]/route";

const ctx = { params: Promise.resolve({ id: "p1" }) };
const request = (body: unknown) => new NextRequest("http://localhost", { method: "PATCH", body: JSON.stringify(body) });
const stuck = (minutes: number) => ({ id: "p1", status: "pending", uploadStatus: "processing", updatedAt: new Date(Date.now() - minutes * 60_000) });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth.mockResolvedValue({ user: { id: "u1" } });
  mocks.gate.mockResolvedValue({ id: "s1" });
  mocks.update.mockResolvedValue({});
});

describe("yarıda kalan Etsy yüklemesi", () => {
  it("yeni işlenen ürün tekrar sıraya alınamaz", async () => {
    mocks.findFirst.mockResolvedValue(stuck(5));
    expect((await ownerPatch(request({ action: "requeue" }), ctx)).status).toBe(409);
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("30 dakikayı geçen ürün sahibi tarafından tekrar sıraya alınır", async () => {
    mocks.findFirst.mockResolvedValue(stuck(31));
    expect((await ownerPatch(request({ action: "requeue" }), ctx)).status).toBe(200);
    expect(mocks.update).toHaveBeenCalledWith({
      where: { id: "p1", userId: "u1", uploadStatus: "processing" },
      data: { uploadStatus: "waiting", status: "pending" },
    });
  });

  it("geç gelen 'uploaded' tekrar sıradaki ürünü yüklenmiş yapar (çift ilan olmaz)", async () => {
    mocks.updateMany.mockResolvedValue({ count: 1 });
    await extensionPatch(request({ clientId: "c", status: "uploaded", listingId: "9" }), ctx);
    expect(mocks.updateMany.mock.calls[0][0].where).toMatchObject({ storeId: "s1", uploadStatus: { in: ["processing", "waiting", "cancelled"] } });
  });

  it("geç gelen 'failed' yok sayılır ve eklenti takılmaz; başka mağazanın ürünü 404", async () => {
    mocks.updateMany.mockResolvedValue({ count: 0 });
    mocks.findFirst.mockResolvedValueOnce({ id: "p1" }).mockResolvedValueOnce(null);
    const late = await extensionPatch(request({ clientId: "c", status: "failed" }), ctx);
    expect(await late.json()).toEqual({ ok: true, ignored: true });
    expect((await extensionPatch(request({ clientId: "c", status: "failed" }), ctx)).status).toBe(404);
  });
});
