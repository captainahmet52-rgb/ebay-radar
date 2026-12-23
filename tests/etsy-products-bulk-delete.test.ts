import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), updateMany: vi.fn(), count: vi.fn(), transaction: vi.fn() }));
vi.mock("@/lib/auth", () => ({ auth: mocks.auth }));
vi.mock("@/lib/prisma", () => ({ prisma: { $transaction: mocks.transaction } }));
vi.mock("@/lib/etsy/serialize", () => ({ etsyProductView: (row: { id: string }) => row }));

import { DELETE } from "@/app/api/etsy/products/route";

const context = { params: Promise.resolve({}) };
const request = (body: unknown) => new NextRequest("http://localhost/api/etsy/products", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth.mockResolvedValue({ user: { id: "seller-1", plan: "starter" } });
  mocks.updateMany.mockResolvedValue({ count: 2 });
  mocks.count.mockResolvedValue(1);
  mocks.transaction.mockImplementation((callback) => callback({ etsyProduct: { updateMany: mocks.updateMany, count: mocks.count } }));
});

describe("Etsy product bulk delete", () => {
  it("scopes selected ids to the authenticated seller", async () => {
    const response = await DELETE(request({ ids: ["11111111-1111-4111-8111-111111111111"] }), context);
    expect(response.status).toBe(200);
    const where = mocks.updateMany.mock.calls[0][0].where;
    expect(JSON.stringify(where)).toContain('"userId":"seller-1"');
    expect(JSON.stringify(where)).toContain('"status":{"not":"archived"}');
  });

  it("applies all filter and search conditions", async () => {
    await DELETE(request({ all: true, filter: "waiting", query: "ring" }), context);
    const where = JSON.stringify(mocks.updateMany.mock.calls[0][0].where);
    expect(where).toContain('"uploadStatus":{"in":["waiting","processing","uploading"]}');
    expect(where).toContain('"contains":"ring"');
  });

  it("cancels waiting products and reports recent uploads as skipped", async () => {
    const response = await DELETE(request({ ids: ["11111111-1111-4111-8111-111111111111"] }), context);
    expect(mocks.updateMany.mock.calls[0][0].data).toEqual({ status: "archived", uploadStatus: "cancelled" });
    expect(JSON.stringify(mocks.updateMany.mock.calls[1][0].where)).toContain('"uploadStatus":{"not":"waiting"}');
    expect(JSON.stringify(mocks.count.mock.calls[0][0].where)).toContain('"updatedAt":{"gte":');
    expect(JSON.stringify(mocks.count.mock.calls[0][0].where)).toContain('"uploadStatus":{"in":["processing","uploading"]}');
    expect(await response.json()).toEqual({ data: { deleted: 4, skipped: 1 } });
  });

  it.each([{}, { ids: [] }, { all: true }, { ids: ["invalid"] }])("rejects invalid bodies without writing: %j", async (body) => {
    const response = await DELETE(request(body), context);
    expect(response.status).toBe(400);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
});
