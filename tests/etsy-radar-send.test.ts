import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { auth, db, create, download, enqueue, convert } = vi.hoisted(() => ({
  auth: vi.fn(),
  create: vi.fn(),
  download: vi.fn(),
  enqueue: vi.fn(),
  convert: vi.fn(),
  db: {
    user: { findUnique: vi.fn() },
    etsyRadarMatchItem: { findFirst: vi.fn() },
    etsyStore: { findFirst: vi.fn() },
    etsyPhotoProduct: { findFirst: vi.fn(), count: vi.fn(), delete: vi.fn() },
  },
}));
vi.mock("@/lib/auth", () => ({ auth }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/queues", () => ({ enqueuePhotoProduct: enqueue }));
vi.mock("@/lib/exchange-rate", () => ({ convertCurrency: convert }));
vi.mock("@/lib/etsy/photo-product", () => ({ createPhotoProduct: create, downloadImage: download, isPhotoProductConfigured: () => true }));
vi.mock("@/lib/etsy/identity", () => ({ getOrCreateEtsyProfileId: vi.fn().mockResolvedValue("p") }));

import { POST } from "@/app/api/etsy/radar/matches/send/route";
import { fullImageUrl, sendMatchItem } from "@/lib/etsy/radar-send";

const input = { userId: "u", etsyProfileId: "p", listingId: "ara-cake-topper", productId: "1000001", storeId: "s", multiplier: 3 };
const item = { title: "Acme Cake Topper", imageUrl: "https://ae01.alicdn.com/kf/a.jpg_220x220.jpg", price: 2, currency: "USD", match: { source: "aliexpress" } };
const post = (multiplier: number) =>
  POST(
    new NextRequest("http://localhost/api/etsy/radar/matches/send", {
      method: "POST",
      body: JSON.stringify({ listingId: "ara-cake-topper", productId: "1000001", storeId: "11111111-1111-4111-8111-111111111111", multiplier }),
    }),
    { params: Promise.resolve({}) }
  );

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("ADMIN_EMAIL", "admin@example.com");
  auth.mockResolvedValue({ user: { id: "u", email: "admin@example.com" } });
  db.user.findUnique.mockResolvedValue({ role: "admin" });
  db.etsyRadarMatchItem.findFirst.mockResolvedValue(item);
  db.etsyStore.findFirst.mockResolvedValue({ currency: "EUR" });
  db.etsyPhotoProduct.count.mockResolvedValue(0);
  convert.mockResolvedValue(5.555);
  download.mockResolvedValue({ bytes: new Uint8Array([1]) });
  create.mockResolvedValue({ ok: true, id: "row", scheduledAt: new Date().toISOString() });
});

describe("Etsy radar mağazaya gönderme", () => {
  it("passes price, note and source key, and downloads the full image", async () => {
    expect(await sendMatchItem(input)).toEqual({ ok: true, id: "row", price: 5.56, currency: "EUR" });
    expect(convert).toHaveBeenCalledWith(6, "USD", "EUR");
    expect(download.mock.calls[0][0]).toBe("https://ae01.alicdn.com/kf/a.jpg");
    expect(create.mock.calls[0][0]).toMatchObject({ price: 5.56, sourceKey: "aliexpress:1000001" });
    expect(create.mock.calls[0][0].note).toContain("Acme Cake Topper");
    expect(enqueue.mock.calls[0][0]).toBe("row");
  });
  it("sends a 1688 item from the user's own research", async () => {
    db.etsyRadarMatchItem.findFirst.mockResolvedValue({ ...item, currency: "CNY", match: { source: "1688" } });
    expect(await sendMatchItem({ ...input, listingId: "arastir-r1" })).toMatchObject({ ok: true });
    expect(db.etsyRadarMatchItem.findFirst.mock.calls[0][0].where.match).toEqual({ research: { id: "r1", userId: "u" } });
    expect(create.mock.calls[0][0].sourceKey).toBe("1688:1000001");
  });
  it("answers 404 for another user's research", async () => {
    db.etsyRadarMatchItem.findFirst.mockResolvedValue(null);
    expect(await sendMatchItem({ ...input, userId: "other", listingId: "arastir-r1" })).toMatchObject({ ok: false, status: 404 });
    expect(create).not.toHaveBeenCalled();
  });
  it("strips the 1688 thumbnail suffix", () => {
    const base = "https://cbu01.alicdn.com/img/ibank/O1CN01_!!39-0-cib.jpg";
    expect(fullImageUrl(`${base}_460x460q100.jpg_.webp`)).toBe(base);
  });
  it("refuses a duplicate before downloading", async () => {
    db.etsyPhotoProduct.findFirst.mockResolvedValue({ id: "old" });
    expect(await sendMatchItem(input)).toMatchObject({ ok: false, status: 409 });
    expect(download).not.toHaveBeenCalled();
  });
  it("maps a unique key race to 409", async () => {
    create.mockRejectedValue(Object.assign(new Error("unique"), { code: "P2002" }));
    expect(await sendMatchItem(input)).toMatchObject({ ok: false, status: 409 });
  });
  it("rejects a missing price and a foreign store", async () => {
    db.etsyRadarMatchItem.findFirst.mockResolvedValueOnce({ ...item, price: null });
    expect(await sendMatchItem(input)).toMatchObject({ status: 422 });
    db.etsyStore.findFirst.mockResolvedValue(null);
    expect(await sendMatchItem(input)).toMatchObject({ status: 404 });
    expect(create).not.toHaveBeenCalled();
  });
  it("deletes the row when enqueue fails", async () => {
    enqueue.mockRejectedValue(new Error("redis"));
    await expect(sendMatchItem(input)).rejects.toThrow("redis");
    expect(db.etsyPhotoProduct.delete).toHaveBeenCalledWith({ where: { id: "row" } });
  });
  it("guards the route", async () => {
    expect((await post(0)).status).toBe(400);
    expect((await post(3)).status).toBe(201);
    auth.mockResolvedValue({ user: { id: "u", email: "other@example.com" } });
    expect((await post(3)).status).toBe(403);
  });
});
