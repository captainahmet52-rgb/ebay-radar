import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  findFirst: vi.fn(),
  update: vi.fn(),
  findMany: vi.fn(),
  count: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ auth: mocks.auth }));
vi.mock("@/lib/prisma", () => ({ prisma: { etsyProduct: {
  findFirst: mocks.findFirst,
  update: mocks.update,
  findMany: mocks.findMany,
  count: mocks.count,
} } }));

import { DELETE, PATCH } from "@/app/api/etsy/products/[id]/route";
import { GET } from "@/app/api/etsy/products/route";

const ctx = { params: Promise.resolve({ id: "product-1" }) };
const product = (uploadStatus: string, updatedAt: Date = new Date()) => ({
  id: "product-1", userId: "user-1", status: "pending", uploadStatus, updatedAt,
});

async function responseBody(response: Response): Promise<Record<string, unknown>> {
  return await response.json() as Record<string, unknown>;
}

describe("Etsy product archive deletion", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.auth.mockResolvedValue({ user: { id: "user-1" } });
    mocks.update.mockResolvedValue({ ...product("uploaded"), createdAt: new Date() });
  });

  it("returns 404 for another user's product", async () => {
    mocks.findFirst.mockResolvedValue(null);
    const response = await DELETE(new NextRequest("http://localhost"), ctx);
    expect(response.status).toBe(404);
  });

  it("archives uploaded products and reports archived", async () => {
    mocks.findFirst.mockResolvedValue(product("uploaded"));
    const response = await DELETE(new NextRequest("http://localhost"), ctx);
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ data: { status: "archived" } }));
    expect(await responseBody(response)).toEqual({ ok: true, archived: true });
  });

  it("rejects recent processing products", async () => {
    mocks.findFirst.mockResolvedValue(product("processing"));
    const response = await DELETE(new NextRequest("http://localhost"), ctx);
    expect(response.status).toBe(409);
  });

  it("archives stale processing products", async () => {
    mocks.findFirst.mockResolvedValue(product("processing", new Date(Date.now() - 31 * 60 * 1000)));
    const response = await DELETE(new NextRequest("http://localhost"), ctx);
    expect(response.status).toBe(200);
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ data: { status: "archived" } }));
  });

  it("archives waiting products and cancels extension upload", async () => {
    mocks.findFirst.mockResolvedValue(product("waiting"));
    await DELETE(new NextRequest("http://localhost"), ctx);
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ data: { status: "archived", uploadStatus: "cancelled" } }));
  });

  it("hides archived products from GET and returns 404 for PATCH", async () => {
    mocks.findFirst.mockResolvedValue(null);
    const patchResponse = await PATCH(new NextRequest("http://localhost", {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "cancel" }),
    }), ctx);
    expect(patchResponse.status).toBe(404);

    mocks.findMany.mockResolvedValue([]);
    mocks.count.mockResolvedValue(0);
    const request = new NextRequest("http://localhost/api/etsy/products");
    Object.defineProperty(request, "nextUrl", { value: new URL(request.url) });
    await GET(request as never, { userId: "user-1" } as never);
    expect(mocks.findMany.mock.calls[0]?.[0].where.AND).toContainEqual({ status: { not: "archived" } });
  });
});
