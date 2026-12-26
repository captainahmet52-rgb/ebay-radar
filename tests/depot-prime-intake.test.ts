import { beforeEach, describe, expect, it, vi } from "vitest";

const depotFindMany = vi.fn();
const depotCreateMany = vi.fn();
const depotUpdate = vi.fn();
const depotUpdateMany = vi.fn();
const scanFindMany = vi.fn();
const scanCreateMany = vi.fn();
const scanUpdateMany = vi.fn();

vi.mock("@/lib/prisma", () => ({
  prisma: {
    depotProduct: {
      findMany: (...a: unknown[]) => depotFindMany(...a),
      createMany: (...a: unknown[]) => depotCreateMany(...a),
      update: (...a: unknown[]) => depotUpdate(...a),
      updateMany: (...a: unknown[]) => depotUpdateMany(...a),
    },
    scanRequest: {
      findMany: (...a: unknown[]) => scanFindMany(...a),
      createMany: (...a: unknown[]) => scanCreateMany(...a),
      updateMany: (...a: unknown[]) => scanUpdateMany(...a),
    },
  },
}));
vi.mock("@/lib/api-helpers", () => ({
  requireCron: (handler: (req: unknown) => unknown) => (req: unknown) => handler(req),
}));
vi.mock("@/lib/ops/notify", () => ({ notifyOperators: vi.fn(), notifyOwner: vi.fn() }));

import { POST } from "@/app/api/depot/intake/route";

function call(products: unknown[]) {
  const req = new Request("http://localhost/api/depot/intake", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ products }),
  });
  return POST(req as never);
}

const item = (asin: string, extra: Record<string, unknown> = {}) => ({ asin, soldCount: 3, title: `Item ${asin}`, ...extra });

beforeEach(() => {
  for (const m of [depotFindMany, depotCreateMany, depotUpdate, depotUpdateMany, scanFindMany, scanCreateMany, scanUpdateMany]) m.mockReset();
  depotCreateMany.mockResolvedValue({ count: 0 });
  depotUpdate.mockResolvedValue({});
  depotUpdateMany.mockResolvedValue({ count: 1 });
  scanFindMany.mockResolvedValue([]);
  scanCreateMany.mockImplementation(async ({ data }: { data: unknown[] }) => ({ count: data.length }));
  scanUpdateMany.mockResolvedValue({ count: 0 });
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

// 1. findMany: intake "var olan ASIN" sorgusu (select asin); 2. findMany: Prime sınıflandırması (isPrime: null)
function depotRows(existing: string[], unknownPrime: { asin: string; amazonMarket: string }[], existingUk: string[] = []) {
  depotFindMany.mockImplementation(async (args: { where: { isPrime?: null; amazonMarket?: string } }) =>
    args.where.isPrime === null
      ? unknownPrime.filter((r) => r.amazonMarket === args.where.amazonMarket) // sınıflandırma pazarla daraltılır
      : [...existing.map((asin) => ({ asin, amazonMarket: "US" })), ...existingUk.map((asin) => ({ asin, amazonMarket: "UK" }))]);
}

describe("intake → Prime sınıflandırması", () => {
  it("isPrime null olan US/UK ürünler pazarına göre ürün tarama kuyruğuna girer; DE sorulmaz", async () => {
    depotRows([], [
      { asin: "B0US000001", amazonMarket: "US" },
      { asin: "B0UK000001", amazonMarket: "UK" },
      { asin: "B0DE000001", amazonMarket: "DE" },
    ]);
    const res = await call([item("B0US000001"), item("B0UK000001", { amazonMarket: "UK" }), item("B0DE000001", { amazonMarket: "DE" })]);
    expect(res.status).toBe(200);
    const queued = scanCreateMany.mock.calls.map((c) => c[0].data as { kind: string; market: string; value: string }[]).flat();
    expect(queued).toEqual([
      expect.objectContaining({ kind: "product", market: "US", value: "B0US000001" }),
      expect.objectContaining({ kind: "product", market: "UK", value: "B0UK000001" }),
    ]);
  });

  it("24 saatten taze 'done' sonuç varsa Prime değeri oradan alınır (kuyruğa girmez)", async () => {
    depotRows([], [
      { asin: "B0PRIME001", amazonMarket: "US" },
      { asin: "B0NOPRIME1", amazonMarket: "US" },
      { asin: "B0NOBUYBX1", amazonMarket: "US" },
    ]);
    scanFindMany.mockResolvedValue([
      { value: "B0PRIME001", result: { buybox_present: true, prime: true } },
      { value: "B0NOPRIME1", result: { buybox_present: true, prime: false } },
      { value: "B0NOBUYBX1", result: { buybox_present: false, prime: false } }, // güvenilmez → bilinmiyor
    ]);
    await call([item("B0PRIME001"), item("B0NOPRIME1"), item("B0NOBUYBX1")]);

    const flags = depotUpdateMany.mock.calls.map((c) => ({ asins: c[0].where.asin.in, isPrime: c[0].data.isPrime }));
    expect(flags).toContainEqual({ asins: ["B0PRIME001"], isPrime: true });
    expect(flags).toContainEqual({ asins: ["B0NOPRIME1"], isPrime: false });
    // yalnız belirsiz olan kuyruğa girer
    const queued = scanCreateMany.mock.calls.map((c) => c[0].data as { value: string }[]).flat().map((d) => d.value);
    expect(queued).toEqual(["B0NOBUYBX1"]);
  });

  it("taze taramadaki teslim günlerini ASIN grubuyla yazar; bilinmeyen sonucu değiştirmez", async () => {
    depotRows([], [
      { asin: "B0DELIVERY1", amazonMarket: "US" },
      { asin: "B0UNKNOWN01", amazonMarket: "US" },
    ]);
    scanFindMany.mockResolvedValue([
      { value: "B0DELIVERY1", result: { buybox_present: true, prime: false, delivery_text: "Tomorrow" }, doneAt: null },
      { value: "B0UNKNOWN01", result: { buybox_present: false, delivery_text: "Today" }, doneAt: null },
    ]);
    await call([item("B0DELIVERY1"), item("B0UNKNOWN01")]);
    expect(depotUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ asin: { in: ["B0DELIVERY1"] }, amazonMarket: "US" }),
      data: { deliveryDays: 1 },
    }));
    expect(depotUpdateMany).not.toHaveBeenCalledWith(expect.objectContaining({ data: { deliveryDays: 0 } }));
  });

  it("kuyruk hatası kabulü düşürmez (200 + console.warn)", async () => {
    depotRows([], [{ asin: "B0US000001", amazonMarket: "US" }]);
    scanCreateMany.mockRejectedValue(new Error("db down"));
    const res = await call([item("B0US000001")]);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, created: 1 });
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("Prime sınıflandırması"), "db down");
  });

  it("Radar isPrime göndermeye çalışsa bile depoya yazılmaz (create/update verisinde yok)", async () => {
    depotRows(["B0EXISTNG1"], []);
    await call([item("B0NEWPROD1", { isPrime: true }), item("B0EXISTNG1", { isPrime: false })]);
    const created = depotCreateMany.mock.calls[0][0].data[0];
    expect(created).not.toHaveProperty("isPrime");
    expect(depotUpdate.mock.calls[0][0].data).not.toHaveProperty("isPrime");
  });

  it("bayrağı zaten dolu ürünler (isPrime null değil) sorgudan gelmez → kuyruk çağrısı yok", async () => {
    depotRows([], []);
    await call([item("B0US000001")]);
    expect(scanCreateMany).not.toHaveBeenCalled();
    expect(scanFindMany).not.toHaveBeenCalled();
  });

  it("aynı ASIN US ve UK'te İKİ ayrı satırdır: UK push'ı US satırını değiştirmez, US güncellemesi UK'e dokunmaz", async () => {
    // depoda yalnız US satırı var → UK push'ı yeni satır yaratır, US'e update atılmaz
    depotRows(["B0SAMEASIN"], []);
    await call([item("B0SAMEASIN", { amazonMarket: "UK", amazonPrice: 9 })]);
    expect(depotUpdate).not.toHaveBeenCalled();
    expect(depotCreateMany.mock.calls[0][0].data).toEqual([expect.objectContaining({ asin: "B0SAMEASIN", amazonMarket: "UK", amazonPrice: 9 })]);

    // ikisi de varsa: her push yalnız KENDİ (asin, pazar) satırını günceller; parti içi çift de ayrı kalır
    depotCreateMany.mockClear();
    depotRows(["B0SAMEASIN"], [], ["B0SAMEASIN"]);
    await call([item("B0SAMEASIN", { amazonMarket: "UK" }), item("B0SAMEASIN", { amazonMarket: "US" }), item("B0SAMEASIN", { amazonMarket: "US" })]);
    expect(depotCreateMany).not.toHaveBeenCalled();
    const keys = depotUpdate.mock.calls.map((c) => c[0].where.asin_amazonMarket);
    expect(keys).toEqual([
      { asin: "B0SAMEASIN", amazonMarket: "UK" },
      { asin: "B0SAMEASIN", amazonMarket: "US" }, // aynı (asin, pazar) tekrarı tek update
    ]);
  });
});
