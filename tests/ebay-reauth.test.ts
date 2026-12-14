import { describe, test, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  updateMany: vi.fn(),
  findUnique: vi.fn(),
  notify: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: { ebayAccount: { updateMany: mocks.updateMany, findUnique: mocks.findUnique } },
}));
vi.mock("@/lib/store-disconnect-notify", () => ({ notifyStoreDisconnected: mocks.notify }));

import {
  EbayReauthRequiredError,
  isInvalidGrant,
  reauthAutoUploadMessage,
  reauthListingError,
  REAUTH_REASON,
} from "@/lib/ebay/reauth";
import { markAccountNeedsReauth } from "@/lib/ebay/reauth-mark";

describe("isInvalidGrant", () => {
  const body = '{"error":"invalid_grant","error_description":"the provided authorization refresh token is invalid"}';

  test("400 + invalid_grant gövdesi → true", () => {
    expect(isInvalidGrant(400, body)).toBe(true);
  });

  test("gövde JSON değilse de invalid_grant metnini yakalar", () => {
    expect(isInvalidGrant(400, "error=invalid_grant")).toBe(true);
  });

  test("400 ama başka hata (invalid_scope) → false", () => {
    expect(isInvalidGrant(400, '{"error":"invalid_scope"}')).toBe(false);
  });

  test("500 / 401 → false (geçici hata mağazayı koparmaz)", () => {
    expect(isInvalidGrant(500, body)).toBe(false);
    expect(isInvalidGrant(401, body)).toBe(false);
  });

  test("boş gövde → false", () => {
    expect(isInvalidGrant(400, "")).toBe(false);
  });
});

describe("mesajlar", () => {
  test("EbayReauthRequiredError tipli ve token içermeyen kısa mesaj taşır", () => {
    const err = new EbayReauthRequiredError();
    expect(err).toBeInstanceOf(Error);
    expect(err.name).toBe("EbayReauthRequiredError");
    expect(err.message).toBe(REAUTH_REASON);
  });

  test("auto-upload günlük mesajı mağaza adını içerir", () => {
    expect(reauthAutoUploadMessage("shop_abc")).toBe(
      "shop_abc: eBay bağlantısı koptu — Mağazalarım'dan yeniden bağla"
    );
  });

  test("ilan hata metni yeniden bağlamayı söyler", () => {
    expect(reauthListingError()).toContain("yeniden bağla");
  });
});

describe("markAccountNeedsReauth", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  test("false→true geçişinde bildirir ve true döner", async () => {
    mocks.updateMany.mockResolvedValue({ count: 1 });
    mocks.findUnique.mockResolvedValue({ id: "a1", userId: "u1", ebayUserId: "shop1" });
    mocks.notify.mockResolvedValue(undefined);
    expect(await markAccountNeedsReauth("a1")).toBe(true);
    expect(mocks.updateMany).toHaveBeenCalledWith({
      where: { id: "a1", needsReauth: false },
      data: expect.objectContaining({ needsReauth: true, reauthReason: REAUTH_REASON, reauthSince: expect.any(Date) }),
    });
    expect(mocks.notify).toHaveBeenCalledTimes(1);
  });

  test("zaten işaretliyse (count 0) bildirim GİTMEZ", async () => {
    mocks.updateMany.mockResolvedValue({ count: 0 });
    expect(await markAccountNeedsReauth("a1")).toBe(false);
    expect(mocks.notify).not.toHaveBeenCalled();
  });

  test("bildirim patlarsa işaretleme yine başarılıdır", async () => {
    mocks.updateMany.mockResolvedValue({ count: 1 });
    mocks.findUnique.mockResolvedValue({ id: "a1", userId: "u1", ebayUserId: "shop1" });
    mocks.notify.mockRejectedValue(new Error("telegram down"));
    await expect(markAccountNeedsReauth("a1")).resolves.toBe(true);
  });
});

// ── Yeniden bağlanınca bekleyen ilanları kuyruğa geri atma ─────────────────────
const q = vi.hoisted(() => ({ listingFindMany: vi.fn(), addBulk: vi.fn() }));
vi.mock("@/lib/queues", () => ({ pollProductQueue: { addBulk: q.addBulk } }));

describe("requeuePendingListings", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  test("yalnız pending_publish + ebayListingId=null ilanları arar, ürünleri tekilleştirip poll-product'a atar", async () => {
    const { prisma } = await import("@/lib/prisma");
    (prisma as unknown as { listing: unknown }).listing = { findMany: q.listingFindMany };
    q.listingFindMany
      .mockResolvedValueOnce([
        { id: "l1", productId: "p1" },
        { id: "l2", productId: "p2" },
        { id: "l3", productId: "p1" },
      ])
      .mockResolvedValueOnce([]);
    q.addBulk.mockResolvedValue([]);

    const { requeuePendingListings } = await import("@/lib/ebay/reauth-requeue");
    const n = await requeuePendingListings("acc1");

    expect(n).toBe(2);
    expect(q.listingFindMany.mock.calls[0][0].where).toMatchObject({
      ebayAccountId: "acc1",
      publishStage: "pending_publish",
      ebayListingId: null,
    });
    const jobs = q.addBulk.mock.calls[0][0] as Array<{ name: string; data: { productId: string } }>;
    expect(jobs.map((j) => j.data.productId)).toEqual(["p1", "p2"]);
    expect(jobs.every((j) => j.name === "poll-product")).toBe(true);
  });

  test("hem active hem hatasız paused (dondurma artığı) ilanları kapsar", async () => {
    const { prisma } = await import("@/lib/prisma");
    (prisma as unknown as { listing: unknown }).listing = { findMany: q.listingFindMany };
    q.listingFindMany.mockResolvedValue([]);
    const { requeuePendingListings } = await import("@/lib/ebay/reauth-requeue");
    await requeuePendingListings("acc1");
    expect(q.listingFindMany.mock.calls[0][0].where.OR).toEqual([
      { status: "active" },
      { status: "paused", lastEbayError: null },
    ]);
  });

  test("bekleyen ilan yoksa kuyruğa hiçbir şey atmaz", async () => {
    const { prisma } = await import("@/lib/prisma");
    (prisma as unknown as { listing: unknown }).listing = { findMany: q.listingFindMany };
    q.listingFindMany.mockResolvedValue([]);
    const { requeuePendingListings } = await import("@/lib/ebay/reauth-requeue");
    expect(await requeuePendingListings("acc1")).toBe(0);
    expect(q.addBulk).not.toHaveBeenCalled();
  });
});

describe("resumeAfterActivation", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "info").mockImplementation(() => {});
  });

  test("needsReauth ise hiçbir şey yapmaz", async () => {
    const { prisma } = await import("@/lib/prisma");
    (prisma as unknown as { listing: unknown }).listing = { findMany: q.listingFindMany };
    const { resumeAfterActivation } = await import("@/lib/ebay/reauth-requeue");
    await resumeAfterActivation("acc1", true, "test");
    expect(q.listingFindMany).not.toHaveBeenCalled();
  });

  test("kuyruk/DB hatası fırlatmaz (aktivasyonu bozmaz)", async () => {
    const { prisma } = await import("@/lib/prisma");
    (prisma as unknown as { listing: unknown }).listing = { findMany: q.listingFindMany };
    q.listingFindMany.mockRejectedValue(new Error("db down"));
    const { resumeAfterActivation } = await import("@/lib/ebay/reauth-requeue");
    await expect(resumeAfterActivation("acc1", false, "test")).resolves.toBeUndefined();
  });

  test("bağlantısı sağlam mağazada bekleyen ilanları kuyruğa atar", async () => {
    const { prisma } = await import("@/lib/prisma");
    (prisma as unknown as { listing: unknown }).listing = { findMany: q.listingFindMany };
    q.listingFindMany.mockResolvedValueOnce([{ id: "l1", productId: "p1" }]).mockResolvedValueOnce([]);
    q.addBulk.mockResolvedValue([]);
    const { resumeAfterActivation } = await import("@/lib/ebay/reauth-requeue");
    await resumeAfterActivation("acc1", false, "test");
    expect(q.addBulk).toHaveBeenCalledTimes(1);
  });
});
