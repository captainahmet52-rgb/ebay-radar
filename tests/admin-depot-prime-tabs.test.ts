import { beforeEach, describe, expect, it, vi } from "vitest";

const depotFindMany = vi.fn();
const depotCount = vi.fn();
const productFindMany = vi.fn();

vi.mock("@/lib/prisma", () => ({
  prisma: {
    depotProduct: { findMany: (...a: unknown[]) => depotFindMany(...a), count: (...a: unknown[]) => depotCount(...a) },
    product: { findMany: (...a: unknown[]) => productFindMany(...a) },
  },
}));
vi.mock("@/lib/api-helpers", () => ({
  requireAdmin: (handler: (req: unknown) => unknown) => (req: unknown) => handler(req),
}));

import { GET } from "@/app/api/admin/depot/route";

const get = (qs: string) => GET(new Request(`http://localhost/api/admin/depot${qs}`) as never, {} as never);

beforeEach(() => {
  depotFindMany.mockReset();
  depotCount.mockReset();
  productFindMany.mockReset();
  depotFindMany.mockResolvedValue([]);
  depotCount.mockResolvedValue(0);
  productFindMany.mockResolvedValue([]);
});

describe("GET /api/admin/depot ?depot=", () => {
  it("geçersiz depo değeri 400", async () => {
    expect((await get("?depot=hepsi")).status).toBe(400);
    expect(depotFindMany).not.toHaveBeenCalled();
  });

  it("prime sekmesi isPrime=true süzer; liste ve sayfa toplamı aynı where ile gelir", async () => {
    await get("?depot=prime");
    const listWhere = depotFindMany.mock.calls[0][0].where;
    expect(JSON.stringify(listWhere)).toContain('"isPrime":true');
    expect(depotCount.mock.calls[0][0].where).toEqual(listWhere);
  });

  it("normal sekmesi isPrime false VEYA null kapsar", async () => {
    productFindMany.mockResolvedValue([{ asin: "A1", amazonMarket: "US", _count: { listings: 1 } }]);
    await get("?depot=normal&uploaded=no");
    const listWhere = depotFindMany.mock.calls[0][0].where;
    const json = JSON.stringify(listWhere);
    expect(json).toContain('{"isPrime":false}');
    expect(json).toContain('{"isPrime":null}');
    expect(json).toContain("NOT"); // yükleme filtresi korunur
  });

  it("meta sekme sayılarını döner; depot verilmezse tüm depo (geri uyum)", async () => {
    depotCount.mockResolvedValue(7);
    const res = await get("");
    const body = await res.json();
    expect(body.meta).toMatchObject({ primeCount: 7, normalCount: 7, total: 7 });
    expect(JSON.stringify(depotFindMany.mock.calls[0][0].where)).not.toContain("isPrime");
  });

  it("satış kanıtı yok → depo listesinde görünmez: liste ve TÜM sayımlar soldCount >= 1 taşır", async () => {
    await get("");
    expect(JSON.stringify(depotFindMany.mock.calls[0][0].where)).toContain('"soldCount":{"gte":1}');
    expect(depotCount.mock.calls).toHaveLength(5); // total, review, grand, prime, normal (yüklenmiş yoksa uploadedTotal sorgusu yok)
    for (const call of depotCount.mock.calls) expect(JSON.stringify(call[0].where)).toContain('"soldCount":{"gte":1}');
  });

  it("market geçersizse 400; geçerliyse liste + TÜM sayımlar o ülkeye daralır", async () => {
    expect((await get("?market=FR")).status).toBe(400);
    expect(depotFindMany).not.toHaveBeenCalled();

    await get("?market=UK&depot=prime");
    expect(JSON.stringify(depotFindMany.mock.calls[0][0].where)).toContain('"amazonMarket":"UK"');
    for (const call of depotCount.mock.calls) expect(JSON.stringify(call[0].where)).toContain('"amazonMarket":"UK"');
  });

  it("'yüklendi' filtresi ASIN + ülke ile eşleşir: ASIN başka ülkenin Product'ıysa bu ülkenin satırı yüklenmiş sayılmaz", async () => {
    productFindMany.mockResolvedValue([{ asin: "A1", amazonMarket: "US", _count: { listings: 2 } }]);
    await get("?market=UK&uploaded=yes");
    const json = JSON.stringify(depotFindMany.mock.calls[0][0].where);
    expect(json).toContain('{"amazonMarket":"US","asin":{"in":["A1"]}}');
  });

  it("uploadedListings satırın kendi ülkesine göre sayılır", async () => {
    productFindMany.mockResolvedValue([{ asin: "A1", amazonMarket: "US", _count: { listings: 2 } }]);
    depotFindMany.mockResolvedValue([
      { id: "d1", asin: "A1", amazonMarket: "US", _count: { distributions: 0 } },
      { id: "d2", asin: "A1", amazonMarket: "UK", _count: { distributions: 0 } },
    ]);
    const body = await (await get("")).json();
    expect(body.data.map((d: { uploadedListings: number }) => d.uploadedListings)).toEqual([2, 0]);
  });
});
