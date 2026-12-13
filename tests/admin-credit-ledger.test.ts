import { describe, it, expect, vi, beforeEach } from "vitest";

/* eslint-disable @typescript-eslint/no-explicit-any */
const mocks = vi.hoisted(() => {
  const create = vi.fn();
  const tx: any = {
    user: {
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      update: vi.fn().mockResolvedValue({}),
      findUnique: vi.fn().mockResolvedValue({ creditBalanceUsd: 40 }),
    },
    creditTransaction: { create },
  };
  const prisma: any = {
    user: { findUnique: vi.fn().mockResolvedValue({ id: "u1", creditBalanceUsd: 50 }) },
    $transaction: vi.fn(async (fn: any) => fn(tx)),
  };
  return { create, prisma };
});

vi.mock("@/lib/prisma", () => ({ prisma: mocks.prisma }));
vi.mock("@/lib/api-helpers", () => ({
  requireAdmin: (handler: any) => (req: any) =>
    handler(req, { userId: "admin", plan: "free", params: Promise.resolve({}) }),
}));

async function call(body: unknown): Promise<Response> {
  const { POST } = (await import("@/app/api/admin/credit/route")) as any;
  const req = new Request("http://localhost/api/admin/credit", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return POST(req, { params: Promise.resolve({}) });
}

describe("admin credit ledger type", () => {
  beforeEach(() => mocks.create.mockClear());

  it("writes type topup for positive amounts", async () => {
    const res = await call({ email: "a@b.co", amountUsd: 25 });
    expect(res.status).toBe(200);
    expect(mocks.create.mock.calls[0][0].data).toMatchObject({
      type: "topup",
      amountUsd: 25,
      note: "Admin yükleme",
    });
  });

  it("writes type adjustment with default note for negative amounts", async () => {
    const res = await call({ email: "a@b.co", amountUsd: -10 });
    expect(res.status).toBe(200);
    expect(mocks.create.mock.calls[0][0].data).toMatchObject({
      type: "adjustment",
      amountUsd: -10,
      note: "Admin düzeltme",
    });
  });

  it("keeps a custom note on adjustments", async () => {
    await call({ email: "a@b.co", amountUsd: -3, note: "çift yükleme" });
    expect(mocks.create.mock.calls[0][0].data.note).toBe("çift yükleme");
  });
});
