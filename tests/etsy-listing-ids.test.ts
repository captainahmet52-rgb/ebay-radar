import { beforeEach, describe, expect, it, vi } from "vitest";

/* eslint-disable @typescript-eslint/no-explicit-any */
const m = vi.hoisted(() => ({ prisma: { etsyProduct: { findMany: vi.fn(), updateMany: vi.fn() }, etsyRankTarget: { createMany: vi.fn() } } as any }));
vi.mock("@/lib/prisma", () => ({ prisma: m.prisma }));
vi.mock("@/lib/ops/notify", () => ({ notifyOperators: vi.fn(), notifyOwner: vi.fn() }));

import { attachListingIds } from "@/lib/etsy/listing-ids";

const products = (rows: object[], taken: object[] = []) => m.prisma.etsyProduct.findMany.mockResolvedValueOnce(rows).mockResolvedValueOnce(taken);

beforeEach(() => {
  vi.resetAllMocks();
  m.prisma.etsyProduct.updateMany.mockResolvedValue({ count: 1 });
});

describe("ilan numarası eşleme", () => {
  it("başlığı tutan ürüne numarayı yazar ve takibe ekler", async () => {
    products([{ id: "p1", title: "Fox Keychain  Hand Painted Gift Idea" }, { id: "p2", title: "Başka ürün" }]);
    expect(await attachListingIds("s1", [{ listingId: "1234567", title: "fox keychain hand painted gift idea" }])).toBe(1);
    expect(m.prisma.etsyProduct.findMany.mock.calls[0][0].where).toEqual({ storeId: "s1", uploadStatus: "uploaded", etsyListingId: null });
    expect(m.prisma.etsyProduct.updateMany).toHaveBeenCalledWith({ where: { id: "p1", etsyListingId: null }, data: { etsyListingId: "1234567" } });
    expect(m.prisma.etsyRankTarget.createMany.mock.calls[0][0].data[0]).toMatchObject({ listingId: "1234567", own: true, keywords: ["fox keychain hand", "fox keychain hand painted gift"] });
  });
  it("140 karakterden uzun başlık kesilmiş haliyle eşleşir", async () => {
    products([{ id: "p1", title: "a".repeat(160) }]);
    expect(await attachListingIds("s1", [{ listingId: "1234567", title: "a".repeat(140) }])).toBe(1);
  });
  it("aynı başlık birden çoksa ya da numara başka üründeyse yazmaz", async () => {
    products([{ id: "p1", title: "Fox" }]);
    expect(await attachListingIds("s1", [{ listingId: "1111111", title: "Fox" }, { listingId: "2222222", title: "Fox" }])).toBe(0);
    products([{ id: "p1", title: "Fox" }, { id: "p2", title: "Fox" }]);
    expect(await attachListingIds("s1", [{ listingId: "1111111", title: "Fox" }])).toBe(0);
    products([{ id: "p1", title: "Fox" }], [{ etsyListingId: "1111111" }]);
    expect(await attachListingIds("s1", [{ listingId: "1111111", title: "Fox" }])).toBe(0);
    expect(m.prisma.etsyProduct.updateMany).not.toHaveBeenCalled();
  });
});
