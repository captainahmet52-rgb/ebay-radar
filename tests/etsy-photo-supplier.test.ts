import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { db, save } = vi.hoisted(() => ({
  save: vi.fn(),
  db: { etsyPhotoProduct: { findUnique: vi.fn(), update: vi.fn() }, etsyProduct: { create: vi.fn() } },
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/etsy/media", () => ({ saveEtsyImage: save }));
vi.mock("@/lib/sharkapi", () => ({ createJob: vi.fn(), getJob: vi.fn(), isFinalStatus: () => true, isSharkApiConfigured: () => true, SharkApiError: class extends Error {} }));

import { advancePhotoProduct } from "@/lib/etsy/photo-product";

const scenes = Array.from({ length: 5 }, (_, scene) => ({ scene, jobId: "j", status: "done", imageUrl: `https://img.example/${scene}.jpg`, attempts: 1, error: null }));
const row = { id: "p", status: "processing", userId: "u", etsyProfileId: "e", etsyStoreId: "s", price: 10, currency: "USD", originalUrl: "https://lean.example/original.jpg", title: "Title", description: "Text", tags: ["a"], sceneJobs: scenes, startedAt: new Date(), etsyProductId: null };

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("OPENAI_API_KEY", "test");
  vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))));
  let n = 0;
  save.mockImplementation(async () => `https://lean.example/scene-${++n}.jpg`);
  db.etsyProduct.create.mockResolvedValue({ id: "ep" });
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("tedarikçi ürününün yayınlanması", () => {
  it("never publishes the supplier photo and links the AliExpress item", async () => {
    db.etsyPhotoProduct.findUnique.mockResolvedValue({ ...row, sourceKey: "aliexpress:1005001" });
    expect(await advancePhotoProduct("p")).toBe("queued");
    const { data } = db.etsyProduct.create.mock.calls[0][0];
    expect(data.images).toHaveLength(5);
    expect(data.images).not.toContain(row.originalUrl);
    expect(data.sourceUrl).toBe("https://www.aliexpress.com/item/1005001.html");
  });
  it("links the 1688 offer and hides the supplier photo", async () => {
    db.etsyPhotoProduct.findUnique.mockResolvedValue({ ...row, sourceKey: "1688:7001002" });
    expect(await advancePhotoProduct("p")).toBe("queued");
    const { data } = db.etsyProduct.create.mock.calls[0][0];
    expect(data.images).not.toContain(row.originalUrl);
    expect(data.sourceUrl).toBe("https://detail.1688.com/offer/7001002.html");
  });
  it("keeps the seller's own photo first for own products", async () => {
    db.etsyPhotoProduct.findUnique.mockResolvedValue({ ...row, sourceKey: null, sceneJobs: scenes.slice(0, 4) });
    expect(await advancePhotoProduct("p")).toBe("queued");
    const { data } = db.etsyProduct.create.mock.calls[0][0];
    expect(data.images[0]).toBe(row.originalUrl);
    expect(data.images).toHaveLength(5);
    expect(data.sourceUrl).toBe(row.originalUrl);
  });
});
