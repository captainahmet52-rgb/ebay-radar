import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), upsert: vi.fn(), saveImage: vi.fn() }));
vi.mock("@/lib/auth", () => ({ auth: mocks.auth }));
vi.mock("@/lib/prisma", () => ({ prisma: { etsyCatalogPrice: { upsert: mocks.upsert } } }));
vi.mock("@/lib/etsy/media", () => ({ saveEtsyImage: mocks.saveImage }));

import { POST } from "@/app/api/admin/etsy/references/route";

const context = { params: Promise.resolve({}) };
const originalAdminEmail = process.env.ADMIN_EMAIL;
const makeRequest = (category = "3D", subCategory = "Kalemlik") => {
  const form = new FormData();
  form.set("category", category);
  form.set("subCategory", subCategory);
  form.set("file", new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], "reference.png", { type: "image/png" }));
  return new NextRequest("http://localhost/api/admin/etsy/references", { method: "POST", body: form });
};

beforeEach(() => {
  vi.clearAllMocks();
  process.env.ADMIN_EMAIL = "admin@example.com";
  mocks.auth.mockResolvedValue({ user: { id: "admin-1", email: "admin@example.com" } });
  mocks.saveImage.mockResolvedValue("https://leanautomation.pro/api/etsy/media/reference.png");
  mocks.upsert.mockResolvedValue({ category: "3D", subCategory: "Kalemlik", referenceImage: "https://leanautomation.pro/api/etsy/media/reference.png" });
});
afterEach(() => {
  if (originalAdminEmail === undefined) delete process.env.ADMIN_EMAIL;
  else process.env.ADMIN_EMAIL = originalAdminEmail;
});

describe("Etsy catalog reference upload", () => {
  it("requires an admin before reading or storing images", async () => {
    mocks.auth.mockResolvedValue({ user: { id: "seller-1", email: "seller@example.com" } });
    const response = await POST(makeRequest(), context);
    expect(response.status).toBe(403);
    expect(mocks.saveImage).not.toHaveBeenCalled();
  });

  it("rejects product names outside the catalog", async () => {
    const response = await POST(makeRequest("3D", "Olmayan ürün"), context);
    expect(response.status).toBe(400);
    expect(mocks.saveImage).not.toHaveBeenCalled();
  });

  it("saves the uploaded image under the selected product", async () => {
    const response = await POST(makeRequest(), context);
    expect(response.status).toBe(201);
    expect(mocks.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { category_subCategory: { category: "3D", subCategory: "Kalemlik" } },
      update: { referenceImage: "https://leanautomation.pro/api/etsy/media/reference.png" },
    }));
  });
});
