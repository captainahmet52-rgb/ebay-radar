import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

const h = vi.hoisted(() => ({
  orders: vi.fn(), create: vi.fn(), updateMany: vi.fn(), update: vi.fn(), groupBy: vi.fn(),
  accounts: vi.fn(), user: vi.fn(), raw: vi.fn(), send: vi.fn(), token: vi.fn(), session: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    order: { findMany: h.orders },
    orderBuyerMessage: { create: h.create, updateMany: h.updateMany, update: h.update, groupBy: h.groupBy },
    ebayAccount: { findMany: h.accounts },
    user: { findUnique: h.user },
    $executeRaw: h.raw,
  },
}));
vi.mock("@/lib/ebay/oauth", () => ({ getValidToken: h.token }));
vi.mock("@/lib/ebay/trading", () => ({ sendMessageToPartner: h.send }));
vi.mock("@/lib/api-helpers", () => ({
  requireAuth: (fn: (req: unknown, ctx: { userId: string }) => unknown) => async (req: unknown) => {
    const userId = h.session();
    if (!userId) return Response.json({ error: "Giriş gerekli" }, { status: 401 });
    return fn(req, { userId });
  },
}));

import {
  DEFAULT_ORDER_MESSAGES, EBAY_BODY_MAX, ORDER_MESSAGE_KINDS, applyOrderMessagePatch, fillOrderMessage,
  orderMessageProblem, orderMessageWhere, parseOrderMessageSettings,
} from "@/lib/ebay/order-messages-core";
import { sendAllOrderMessages, sendOrderMessagesForAccount } from "@/lib/ebay/order-messages";
import { GET, PATCH } from "@/app/api/messages/order-messages/route";

const NOW = new Date("2026-12-27T12:00:00.000Z");
const SINCE = "2026-12-01T00:00:00.000Z";
const ON = { thanks: { since: SINCE, text: "Thanks for {item}" } };
const ACC = { id: "a1", userId: "u1", marketplace: "EBAY_US" };
const ORDER = {
  id: "o1", buyerUsername: "buyer1", trackingNumber: null, carrierCode: null,
  listing: { ebayListingId: "123", product: { title: "Blue Lamp" } }, buyerMessages: [],
};

beforeEach(() => {
  Object.values(h).forEach((m) => m.mockReset());
  h.orders.mockResolvedValue([ORDER]);
  h.create.mockResolvedValue({ id: "m1" });
  h.updateMany.mockResolvedValue({ count: 1 });
  h.token.mockResolvedValue("tok");
  h.send.mockResolvedValue({ ack: "Success", errors: [] });
  h.session.mockReturnValue("u1");
  h.user.mockResolvedValue({ orderMessages: null });
  h.groupBy.mockResolvedValue([]);
});

describe("core", () => {
  it("accepts defaults and rejects forbidden text", () => {
    for (const k of ORDER_MESSAGE_KINDS) expect(orderMessageProblem(DEFAULT_ORDER_MESSAGES[k])).toBeNull();
    for (const bad of ["", "x".repeat(1501), "see www.a.com", "mail a@b.com", "call +1 555 123 4567", "from Amazon", "<b>hi</b>", "Hi {buyer}"]) {
      expect(orderMessageProblem(bad)).not.toBeNull();
    }
  });

  it("fills placeholders, hides Amazon carrier and shortens the title", () => {
    expect(fillOrderMessage("{item} / {carrier} / {tracking}", { item: "Lamp", carrier: "usps", tracking: "94001111" }))
      .toBe("Lamp / USPS / 94001111");
    expect(fillOrderMessage("{carrier}", { item: "", carrier: "Amazon" })).toBe("the carrier");
    const body = fillOrderMessage("a".repeat(1490) + "{item} end", { item: "t".repeat(900) });
    expect(body.length).toBeLessThanOrEqual(EBAY_BODY_MAX);
    expect(body.endsWith(" end")).toBe(true);
  });

  it("defaults to off and keeps since when only the text changes", () => {
    const off = parseOrderMessageSettings(null).thanks;
    expect(off.since).toBeNull();
    const on = applyOrderMessagePatch(off, { enabled: true }, NOW);
    expect(on.since).toBe(NOW.toISOString());
    const later = new Date(NOW.getTime() + 1000);
    expect(applyOrderMessagePatch(on, { enabled: true, text: "new" }, later).since).toBe(on.since);
    const reopened = applyOrderMessagePatch(applyOrderMessagePatch(on, { enabled: false }, later), { enabled: true }, later);
    expect(reopened.since).toBe(later.toISOString());
  });

  it("uses the later of since and the day window", () => {
    expect(orderMessageWhere("thanks", SINCE, NOW)).toEqual({
      createdAt: { gte: new Date("2026-12-24T12:00:00.000Z") },
      fulfillmentStatus: { in: ["verified", "fulfilled"] },
    });
    expect(orderMessageWhere("shipped", "2026-12-26T00:00:00.000Z", NOW)).toMatchObject({
      shippedAt: { gte: new Date("2026-12-26T00:00:00.000Z") }, trackingNumber: { not: null },
    });
    expect(orderMessageWhere("delivered", SINCE, NOW)).toMatchObject({
      deliveredAt: { gte: new Date("2026-12-20T12:00:00.000Z") }, fulfillmentStatus: { not: "cancelled" },
      createdAt: { gte: new Date(SINCE) },
    });
    expect(orderMessageWhere("delivered", "2026-10-01T00:00:00.000Z", NOW).createdAt).toEqual({
      gte: new Date("2026-11-27T12:00:00.000Z"),
    });
  });
});

describe("sending", () => {
  it("claims before sending, once", async () => {
    await expect(sendOrderMessagesForAccount(ACC, ON, NOW)).resolves.toEqual({ sent: 1, failed: 0 });
    expect(h.send).toHaveBeenCalledTimes(1);
    expect(h.send.mock.calls[0][2]).toMatchObject({ itemId: "123", recipientId: "buyer1", body: "Thanks for Blue Lamp" });
    expect(h.create.mock.invocationCallOrder[0]).toBeLessThan(h.send.mock.invocationCallOrder[0]);
  });

  it("skips when another run already claimed it", async () => {
    h.create.mockRejectedValue(new Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "5" }));
    await sendOrderMessagesForAccount(ACC, ON, NOW);
    expect(h.send).not.toHaveBeenCalled();
  });

  it("retries an explicit Failure by claiming atomically, capped at 3 attempts", async () => {
    h.send.mockResolvedValue({ ack: "Failure", errors: ["no buyer1"] });
    await sendOrderMessagesForAccount(ACC, ON, NOW);
    expect(h.update.mock.calls[0][0].data).toEqual({ status: "failed", error: "no alıcı" });
    expect(h.orders.mock.calls[0][0].where.OR[1].buyerMessages.some.attempts).toEqual({ lt: 3 });
    h.orders.mockResolvedValue([{ ...ORDER, buyerMessages: [{ id: "m1", attempts: 2 }] }]);
    await sendOrderMessagesForAccount(ACC, ON, NOW);
    expect(h.updateMany.mock.calls[0][0].where).toEqual({ id: "m1", status: "failed", attempts: 2 });
    h.updateMany.mockResolvedValue({ count: 0 });
    h.send.mockClear();
    await sendOrderMessagesForAccount(ACC, ON, NOW);
    expect(h.send).not.toHaveBeenCalled();
  });

  it("never retries an ambiguous result", async () => {
    for (const result of [null, { ack: "Unknown", errors: [] }, { ack: "Failure", errors: ["XML ayrıştırılamadı"] }]) {
      h.update.mockClear();
      if (result) h.send.mockResolvedValue(result);
      else h.send.mockRejectedValue(new Error("timeout"));
      await sendOrderMessagesForAccount(ACC, ON, NOW);
      expect(h.update.mock.calls[0][0].data.attempts).toBe(3);
    }
  });

  it("makes no eBay call when everything is off", async () => {
    await sendOrderMessagesForAccount(ACC, null, NOW);
    expect(h.orders).not.toHaveBeenCalled();
    expect(h.token).not.toHaveBeenCalled();
    expect(h.send).not.toHaveBeenCalled();
  });

  it("queries only healthy stores and continues after a store error", async () => {
    const acc = { ...ACC, ebayUserId: "s", user: { orderMessages: { thanks: { since: new Date().toISOString(), text: "Hi" } } } };
    h.accounts.mockResolvedValue([acc, { ...acc, id: "a2" }]);
    h.token.mockRejectedValueOnce(new Error("x"));
    await sendAllOrderMessages(() => {});
    expect(h.accounts.mock.calls[0][0].where).toMatchObject({ isActive: true, needsReauth: false });
    expect(h.send).toHaveBeenCalledTimes(1);
  });
});

describe("route", () => {
  const call = (fn: typeof PATCH, body?: unknown) =>
    fn({ json: async () => body } as never, { params: Promise.resolve({}) });

  it("requires login", async () => {
    h.session.mockReturnValue(null);
    expect((await call(GET)).status).toBe(401);
  });

  it("returns defaults and counts", async () => {
    h.groupBy.mockResolvedValue([{ kind: "thanks", status: "sent", _count: { _all: 4 } }]);
    const j = await (await call(GET)).json();
    expect(j.data.thanks).toMatchObject({ enabled: false, text: DEFAULT_ORDER_MESSAGES.thanks, sent30d: 4, failed30d: 0 });
  });

  it("rejects bad input without writing", async () => {
    expect((await call(PATCH, { kind: "other" })).status).toBe(400);
    expect((await call(PATCH, { kind: "thanks", text: "visit www.x.com" })).status).toBe(400);
    expect(h.raw).not.toHaveBeenCalled();
  });

  it("merges only the changed kind", async () => {
    const res = await call(PATCH, { kind: "shipped", enabled: true });
    expect(res.status).toBe(200);
    const [, kind, json, userId] = h.raw.mock.calls[0];
    expect([kind, userId]).toEqual(["shipped", "u1"]);
    expect(Object.keys(JSON.parse(json))).toEqual(["since", "text"]);
  });
});
