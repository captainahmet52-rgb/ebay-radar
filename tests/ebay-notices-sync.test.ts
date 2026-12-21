import { beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({
  account: vi.fn(), latest: vi.fn(), known: vi.fn(), create: vi.fn(), update: vi.fn(), noticeMany: vi.fn(),
  headers: vi.fn(), bodies: vi.fn(), owner: vi.fn(), customer: vi.fn(), session: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    ebayAccount: { findUnique: hoisted.account },
    ebayNotice: {
      findFirst: hoisted.latest,
      findMany: (a: { where: { messageId?: unknown } }) => (a.where.messageId ? hoisted.known(a) : hoisted.noticeMany(a)),
      create: hoisted.create,
      update: hoisted.update,
    },
  },
}));
vi.mock("@/lib/ebay/oauth", () => ({ getValidToken: async () => "tok" }));
vi.mock("@/lib/ebay/trading", () => ({ fetchEbayNoticeHeaders: hoisted.headers, fetchEbayNoticeBodies: hoisted.bodies }));
vi.mock("@/lib/ops/notify", () => ({ notifyOwner: hoisted.owner }));
vi.mock("@/lib/telegram", () => ({ notifyUserTelegram: hoisted.customer }));
vi.mock("@/lib/api-helpers", () => ({
  requireAuth: (h: (req: unknown, ctx: { userId: string }) => unknown) => async (req: unknown) => {
    const userId = hoisted.session();
    if (!userId) return Response.json({ error: "Giriş gerekli" }, { status: 401 });
    return h(req, { userId });
  },
}));

import { syncAccountNotices } from "@/lib/ebay/notices";
import { GET } from "@/app/api/messages/notices/route";

const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();
const daysAgo = (d: number) => hoursAgo(d * 24);
const DAY_MS = 24 * 3600_000;

beforeEach(() => {
  Object.values(hoisted).forEach((m) => m.mockReset());
  hoisted.account.mockResolvedValue({ id: "a1", userId: "u1", ebayUserId: "za_bdnz_q1y", marketplace: "EBAY_US", isActive: true, needsReauth: false });
  hoisted.latest.mockResolvedValue(null);
  hoisted.known.mockResolvedValue([]);
  hoisted.create.mockResolvedValue({ id: "n1" });
  hoisted.customer.mockResolvedValue(true);
});

describe("syncAccountNotices", () => {
  it("skips inactive and needsReauth accounts without calling eBay", async () => {
    hoisted.account.mockResolvedValue({ id: "a1", userId: "u1", ebayUserId: "s", marketplace: "EBAY_US", isActive: false, needsReauth: false });
    await syncAccountNotices("a1");
    hoisted.account.mockResolvedValue({ id: "a1", userId: "u1", ebayUserId: "s", marketplace: "EBAY_US", isActive: true, needsReauth: true });
    await syncAccountNotices("a1");
    expect(hoisted.headers).not.toHaveBeenCalled();
  });

  it("alerts owner and customer once for a fresh restriction and sets notifiedAt", async () => {
    hoisted.headers.mockResolvedValue([{ messageId: "m1", sender: "eBay", subject: "Restricted", receivedAt: hoursAgo(1) }]);
    hoisted.bodies.mockResolvedValue([{ messageId: "m1", sender: "eBay", subject: "Your account was restricted", receivedAt: hoursAgo(1), body: "Details" }]);
    const s = await syncAccountNotices("a1");
    expect(s).toMatchObject({ created: 1, alerted: 1, skippedOld: 0 });
    expect(hoisted.owner).toHaveBeenCalledWith("urgent", expect.stringContaining("za_bdnz_q1y: eBay'den kısıtlama mesajı geldi"), expect.objectContaining({ dedupeKey: "ebay.notice.m1" }));
    expect(hoisted.customer).toHaveBeenCalledWith("u1", expect.stringContaining("kısıtlama"));
    expect(hoisted.update).toHaveBeenCalledWith(expect.objectContaining({ data: { notifiedAt: expect.any(Date) } }));
  });

  it("stores but does not alert notices older than 48h (notifiedAt set as deliberate skip)", async () => {
    hoisted.headers.mockResolvedValue([{ messageId: "m2", sender: "eBay", subject: "x", receivedAt: hoursAgo(100) }]);
    hoisted.bodies.mockResolvedValue([{ messageId: "m2", sender: "eBay", subject: "Selling limit", receivedAt: hoursAgo(100), body: "limit" }]);
    const s = await syncAccountNotices("a1");
    expect(s).toMatchObject({ created: 1, alerted: 0, skippedOld: 1 });
    expect(hoisted.owner).not.toHaveBeenCalled();
    expect(hoisted.customer).not.toHaveBeenCalled();
    expect(hoisted.update).toHaveBeenCalledTimes(1);
  });

  it("first lookback is 30 days when no notice is stored yet", async () => {
    hoisted.headers.mockResolvedValue([]);
    await syncAccountNotices("a1");
    const since = hoisted.headers.mock.calls[0][2] as Date;
    expect(Math.round((Date.now() - since.getTime()) / DAY_MS)).toBe(30);
  });

  it("restriction still alerts at 13 days old; skipped at 15 days; limit skipped at 3 days", async () => {
    const run = async (id: string, subject: string, body: string, age: string) => {
      hoisted.owner.mockReset();
      hoisted.headers.mockResolvedValue([{ messageId: id, sender: "eBay", subject, receivedAt: age }]);
      hoisted.bodies.mockResolvedValue([{ messageId: id, sender: "eBay", subject, receivedAt: age, body }]);
      return syncAccountNotices("a1");
    };
    const freeze = "Due to unusual selling activity detected on your account, your payouts are on hold.";
    expect(await run("f1", "Take action now to restore your payouts", freeze, daysAgo(13))).toMatchObject({ alerted: 1, skippedOld: 0 });
    expect(hoisted.owner).toHaveBeenCalled();
    expect(await run("f2", "Take action now to restore your payouts", freeze, daysAgo(15))).toMatchObject({ alerted: 0, skippedOld: 1 });
    expect(hoisted.owner).not.toHaveBeenCalled();
    expect(await run("f3", "Your selling limits", "limit", daysAgo(3))).toMatchObject({ alerted: 0, skippedOld: 1 });
  });

  it("swallows only the unique-constraint error (P2002); other DB errors propagate", async () => {
    hoisted.headers.mockResolvedValue([{ messageId: "m6", sender: "eBay", subject: "Restricted", receivedAt: hoursAgo(1) }]);
    hoisted.bodies.mockResolvedValue([{ messageId: "m6", sender: "eBay", subject: "Restricted", receivedAt: hoursAgo(1), body: "x" }]);
    hoisted.create.mockRejectedValue(Object.assign(new Error("dup"), { code: "P2002" }));
    await expect(syncAccountNotices("a1")).resolves.toMatchObject({ created: 0 });
    hoisted.create.mockRejectedValue(Object.assign(new Error("db down"), { code: "P1001" }));
    await expect(syncAccountNotices("a1")).rejects.toThrow("db down");
  });

  it("does not alert for kind other and never re-alerts a known or duplicate message", async () => {
    hoisted.headers.mockResolvedValue([
      { messageId: "m3", sender: "eBay", subject: "News", receivedAt: hoursAgo(1) },
      { messageId: "m4", sender: "eBay", subject: "Known", receivedAt: hoursAgo(1) },
    ]);
    hoisted.known.mockResolvedValue([{ messageId: "m4" }]);
    hoisted.bodies.mockResolvedValue([{ messageId: "m3", sender: "eBay", subject: "News", receivedAt: hoursAgo(1), body: "new features" }]);
    await syncAccountNotices("a1");
    expect(hoisted.bodies).toHaveBeenCalledWith("EBAY_US", "tok", ["m3"]);
    expect(hoisted.owner).not.toHaveBeenCalled();
    hoisted.create.mockReset();
    hoisted.create.mockRejectedValue(Object.assign(new Error("unique"), { code: "P2002" }));
    hoisted.bodies.mockResolvedValue([{ messageId: "m5", sender: "eBay", subject: "Restricted", receivedAt: hoursAgo(1), body: "restricted" }]);
    hoisted.headers.mockResolvedValue([{ messageId: "m5", sender: "eBay", subject: "r", receivedAt: hoursAgo(1) }]);
    await syncAccountNotices("a1");
    expect(hoisted.owner).not.toHaveBeenCalled();
  });
});

describe("GET /api/messages/notices tenant scoping", () => {
  it("returns 401 without a session", async () => {
    hoisted.session.mockReturnValue(null);
    const res = await GET(new Request("http://x/api/messages/notices") as never, { params: Promise.resolve({}) });
    expect(res.status).toBe(401);
    expect(hoisted.noticeMany).not.toHaveBeenCalled();
  });

  it("filters by the session user's accounts only and ignores query-supplied ids", async () => {
    hoisted.session.mockReturnValue("u1");
    hoisted.noticeMany.mockResolvedValue([
      { id: "n1", subject: "S", body: "B", kind: "limit", receivedAt: new Date("2026-12-20T00:00:00Z"), createdAt: new Date(), ebayAccount: { ebayUserId: "shop1" } },
    ]);
    const res = await GET(new Request("http://x/api/messages/notices?userId=u2&ebayAccountId=a9") as never, { params: Promise.resolve({}) });
    const where = hoisted.noticeMany.mock.calls[0][0].where;
    expect(where.ebayAccount).toEqual({ userId: "u1" });
    expect(JSON.stringify(where)).not.toContain("u2");
    expect(JSON.stringify(where)).not.toContain("a9");
    const json = await res.json();
    expect(json.data[0]).toMatchObject({ store: "shop1", kind: "limit", receivedAt: "2026-12-20T00:00:00.000Z" });
    expect(json.data[0].ebayAccount).toBeUndefined();
  });
});
