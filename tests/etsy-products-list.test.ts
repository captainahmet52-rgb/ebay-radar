import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), findMany: vi.fn(), count: vi.fn() }));
vi.mock("@/lib/auth", () => ({ auth: mocks.auth }));
vi.mock("@/lib/prisma", () => ({ prisma: { etsyProduct: { findMany: mocks.findMany, count: mocks.count } } }));
vi.mock("@/lib/etsy/serialize", () => ({ etsyProductView: (row: { id: string }) => ({ id: row.id }) }));

import { GET } from "@/app/api/etsy/products/route";

const context = { params: Promise.resolve({}) };
const request = (query = "") => new NextRequest(`http://localhost/api/etsy/products${query}`);

beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth.mockResolvedValue({ user: { id: "seller-1", plan: "starter" } });
  mocks.findMany.mockResolvedValue([{ id: "product-1" }]);
  mocks.count.mockResolvedValue(37);
});

describe("Etsy product pagination", () => {
  it("requires a logged-in seller before reading products", async () => {
    mocks.auth.mockResolvedValue(null);
    const response = await GET(request(), context);
    expect(response.status).toBe(401);
    expect(mocks.findMany).not.toHaveBeenCalled();
  });

  it("scopes search and pagination to the seller", async () => {
    const response = await GET(request("?page=2&filter=uploaded&query=brooch"), context);
    expect(response.status).toBe(200);
    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        userId: "seller-1",
        AND: [
          { status: { not: "archived" } },
          { status: { not: "error" } },
          { uploadStatus: "uploaded" },
        ],
        OR: [
          { title: { contains: "brooch", mode: "insensitive" } },
          { store: { name: { contains: "brooch", mode: "insensitive" } } },
        ],
      },
      skip: 24,
      take: 24,
    }));
    expect(await response.json()).toEqual({ data: { products: [{ id: "product-1" }], total: 37, page: 2, pageSize: 24 } });
  });

  it("rejects an invalid page before querying the database", async () => {
    const response = await GET(request("?page=-2"), context);
    expect(response.status).toBe(400);
    expect(mocks.findMany).not.toHaveBeenCalled();
  });

  it("limits waiting to queued and active upload states", async () => {
    await GET(request("?filter=waiting"), context);
    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ AND: [
      { status: { not: "archived" } }, { status: { not: "error" } },
      { uploadStatus: { in: ["waiting", "processing", "uploading"] } },
    ] }) }));
  });
});
