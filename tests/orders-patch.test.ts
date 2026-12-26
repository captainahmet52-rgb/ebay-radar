import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const m = vi.hoisted(() => ({
  find: vi.fn(),
  update: vi.fn(),
  updateMany: vi.fn(),
  userFind: vi.fn(),
  buyerFind: vi.fn(),
  recompute: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => ({ user: { id: "u1" } })) }));
vi.mock("@/lib/orders/real-profit", () => ({ recomputeOrderProfit: m.recompute }));
vi.mock("@/lib/prisma", () => {
  const db = {
    order: { findFirst: m.find, update: m.update, updateMany: m.updateMany },
    user: { findUnique: m.userFind },
    amazonBuyer: { findFirst: m.buyerFind },
  };
  return { prisma: { ...db, $transaction: (fn: (tx: typeof db) => unknown) => fn(db) } };
});

import { PATCH } from "@/app/api/orders/[id]/route";

const call = (body: unknown) =>
  PATCH(new NextRequest("http://x/api", { method: "PATCH", body: JSON.stringify(body) }), { params: Promise.resolve({ id: "o1" }) });
const NO = "123-1234567-1234567";

beforeEach(() => {
  vi.clearAllMocks();
  m.find.mockResolvedValue({ amazonOrderId: null });
  m.userFind.mockResolvedValue({ botAutoOrder: false });
  m.updateMany.mockResolvedValue({ count: 1 });
  m.recompute.mockResolvedValue(undefined);
});

describe("PATCH /api/orders/[id]", () => {
  it("başkasının siparişi → 404, sahiplik where'de", async () => {
    m.find.mockResolvedValue(null);
    expect((await call({ sellerNote: "x" })).status).toBe(404);
    expect(m.find.mock.calls[0][0].where).toEqual({ id: "o1", userId: "u1" });
    expect(m.update).not.toHaveBeenCalled();
  });
  it("boş gövde / geçersiz tutar → 400", async () => {
    expect((await call({})).status).toBe(400);
    expect((await call({ amazonPaidTotal: 0 })).status).toBe(400);
  });
  it("boş not null olur, tutar manual yazılır ve kâr yenilenir", async () => {
    expect((await call({ sellerNote: "  ", amazonPaidTotal: 12.5 })).status).toBe(200);
    expect(m.update.mock.calls[0][0].data).toEqual({ sellerNote: null, amazonPaidTotal: 12.5, amazonPaidSource: "manual" });
    expect(m.recompute).toHaveBeenCalledWith("o1", { clearIfUnknown: false });
  });
  it("bot açık → 409, hiçbir şey yazılmaz", async () => {
    m.userFind.mockResolvedValue({ botAutoOrder: true });
    expect((await call({ amazonOrderId: NO, sellerNote: "x" })).status).toBe(409);
    expect(m.updateMany).not.toHaveBeenCalled();
    expect(m.update).not.toHaveBeenCalled();
  });
  it("yarış (kapılamadı) → 409, diğer alanlar yazılmaz", async () => {
    m.updateMany.mockResolvedValue({ count: 0 });
    expect((await call({ amazonOrderId: NO, sellerNote: "x", amazonPaidTotal: 5 })).status).toBe(409);
    expect(m.update).not.toHaveBeenCalled();
    expect(m.recompute).not.toHaveBeenCalled();
  });
  it("zaten numarası olan sipariş düzeltilemez", async () => {
    m.find.mockResolvedValue({ amazonOrderId: "999-9999999-9999999" });
    expect((await call({ amazonOrderId: NO })).status).toBe(409);
    expect(m.updateMany).not.toHaveBeenCalled();
  });
  it("numara girişi atomik ve satıcı adına", async () => {
    expect((await call({ amazonOrderId: NO })).status).toBe(200);
    const { where, data } = m.updateMany.mock.calls[0][0];
    expect(where).toMatchObject({ userId: "u1", amazonOrderId: null, trackingNumber: null });
    expect(data).toMatchObject({ autoOrderStatus: "placed", managedStatus: "self_order", placedBy: "seller", placedByUserId: "u1" });
  });
  it("başkasının Amazon hesabı → 404", async () => {
    m.buyerFind.mockResolvedValue(null);
    expect((await call({ amazonBuyerId: "b9", sellerNote: "x" })).status).toBe(404);
    expect(m.update).not.toHaveBeenCalled();
  });
});
