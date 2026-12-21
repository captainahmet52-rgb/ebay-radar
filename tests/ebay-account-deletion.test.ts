import { beforeEach, describe, expect, it, vi } from "vitest";

/* eslint-disable @typescript-eslint/no-explicit-any */
const m = vi.hoisted(() => ({
  prisma: {
    ebayAccount: { deleteMany: vi.fn() },
    deliveryPhoto: { deleteMany: vi.fn() },
    order: { updateMany: vi.fn() },
    ebayBuyerMessage: { updateMany: vi.fn() },
    $transaction: vi.fn(),
  } as any,
  verify: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: m.prisma }));
vi.mock("@/lib/ebay/notification-verify", () => ({
  verifyEbayNotificationSignature: m.verify,
  looksLikeEbaySignature: () => true,
}));

import { POST } from "@/app/api/ebay/account-deletion/route";

const USERNAME = "buyer_secret_name";
const USER_ID = "IMMUTABLE-ID-123";

function req(body: string) {
  return new Request("http://localhost/api/ebay/account-deletion", {
    method: "POST",
    headers: { "x-ebay-signature": "sig" },
    body,
  }) as any;
}
const notification = JSON.stringify({ notification: { data: { username: USERNAME, userId: USER_ID } } });

let logs: unknown[][];

beforeEach(() => {
  vi.clearAllMocks();
  logs = [];
  for (const k of ["info", "error", "warn", "log"] as const) {
    vi.spyOn(console, k).mockImplementation((...a: unknown[]) => void logs.push(a));
  }
  m.verify.mockResolvedValue(true);
  m.prisma.ebayAccount.deleteMany.mockResolvedValue({ count: 0 });
  m.prisma.deliveryPhoto.deleteMany.mockResolvedValue({ count: 0 });
  m.prisma.order.updateMany.mockResolvedValue({ count: 0 });
  m.prisma.ebayBuyerMessage.updateMany.mockResolvedValue({ count: 0 });
  m.prisma.$transaction.mockImplementation((ops: Promise<unknown>[]) => Promise.all(ops));
});

describe("eBay account-deletion POST", () => {
  it("doğrulanmış bildirimde iki kimlikle sadece biten siparişleri siler", async () => {
    const res = await POST(req(notification));

    expect(res.status).toBe(200);
    expect(m.prisma.ebayAccount.deleteMany).toHaveBeenCalledWith({ where: { ebayUserId: USER_ID } });
    const where = m.prisma.order.updateMany.mock.calls[0][0].where;
    expect(where.buyerUsername).toEqual({ in: [USERNAME, USER_ID], mode: "insensitive" });
    expect(where.OR).toEqual([{ shippedAt: { not: null } }, { fulfillmentStatus: { in: ["fulfilled", "cancelled"] } }]);
    expect(m.prisma.deliveryPhoto.deleteMany).toHaveBeenCalledWith({ where: { order: where } });
    expect(m.prisma.order.updateMany.mock.calls[0][0].data).toMatchObject({ buyerUsername: null, shipToLine1: null, shipToPhone: null });
    expect(m.prisma.ebayBuyerMessage.updateMany).toHaveBeenCalledWith({
      where: { sender: { in: [USERNAME, USER_ID], mode: "insensitive" } },
      data: { sender: null, subject: null, body: "[silindi]", reply: null },
    });
  });

  it("doğrulanmamış bildirimde hiçbir şey silmez ve 200 döner", async () => {
    m.verify.mockResolvedValue(false);
    const res = await POST(req(notification));

    expect(res.status).toBe(200);
    expect(m.prisma.ebayAccount.deleteMany).not.toHaveBeenCalled();
    expect(m.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("veritabanı hatasında 500 döner, log kullanıcı verisi içermez", async () => {
    m.prisma.$transaction.mockRejectedValue(new Error("db down"));
    const res = await POST(req(notification));

    expect(res.status).toBe(500);
    expect(JSON.stringify(logs)).toContain("db down");
  });

  it("bozuk gövdede 200 döner ve silme yapmaz", async () => {
    const res = await POST(req("{not json"));

    expect(res.status).toBe(200);
    expect(m.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("hiçbir konsol çıktısı kullanıcı adını ya da userId'yi içermez", async () => {
    await POST(req(notification));
    m.prisma.$transaction.mockRejectedValue(new Error("db down"));
    await POST(req(notification));

    const all = JSON.stringify(logs);
    expect(all).not.toContain(USERNAME);
    expect(all).not.toContain(USER_ID);
  });
});
