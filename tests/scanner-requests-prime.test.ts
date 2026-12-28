import { beforeEach, describe, expect, it, vi } from "vitest";

const scanFindFirst = vi.fn();
const scanUpdate = vi.fn();
const depotUpdateMany = vi.fn();

vi.mock("@/lib/prisma", () => ({
  prisma: {
    scanRequest: { findFirst: (...a: unknown[]) => scanFindFirst(...a), update: (...a: unknown[]) => scanUpdate(...a) },
    depotProduct: { updateMany: (...a: unknown[]) => depotUpdateMany(...a) },
  },
}));
vi.mock("@/lib/scanner/agents", () => ({ recordWork: vi.fn() }));

import { primeFromProductResult, submitRequestResults } from "@/lib/scanner/requests";

const agent = { id: "ag1" } as never;

describe("primeFromProductResult", () => {
  it("buy-box varken prime true/false aynen alınır", () => {
    expect(primeFromProductResult({ buybox_present: true, prime: true })).toBe(true);
    expect(primeFromProductResult({ buybox_present: true, prime: false })).toBe(false);
  });
  it("buy-box varken prime=false ama Amazon gönderiyorsa (oturumsuz Chrome rozet göstermez) true", () => {
    expect(primeFromProductResult({ buybox_present: true, prime: false, ships_from_amazon: true })).toBe(true);
  });
  it("prime=false + ships_from_amazon null/false/yok → false", () => {
    for (const ships of [null, false, undefined, "true"]) {
      expect(primeFromProductResult({ buybox_present: true, prime: false, ships_from_amazon: ships })).toBe(false);
    }
  });
  it("satıcı Amazon.com ise gönderen yazmasa da true; başkası gönderiyorsa ya da buy-box yoksa değil", () => {
    const amazon = { buybox_present: true, prime: false, sold_by_amazon: true };
    expect(primeFromProductResult({ ...amazon, ships_from_amazon: null })).toBe(true);
    expect(primeFromProductResult({ ...amazon, ships_from_amazon: false })).toBe(false);
    expect(primeFromProductResult({ ...amazon, sold_by_amazon: "true" })).toBe(false);
    expect(primeFromProductResult({ ...amazon, buybox_present: false })).toBeNull();
  });
  it("buy-box yoksa ships_from_amazon=true bile olsa null", () => {
    expect(primeFromProductResult({ buybox_present: false, prime: false, ships_from_amazon: true })).toBeNull();
    expect(primeFromProductResult({ page_ok: false, buybox_present: true, prime: false, ships_from_amazon: true })).toBeNull();
  });
  it("buy-box yok / sayfa yok / bozuk veri → null (bilinmiyor)", () => {
    for (const bad of [
      { buybox_present: false, prime: false },
      { buybox_present: false, prime: true },
      { prime: true },
      { buybox_present: true, page_ok: false, prime: true },
      { buybox_present: true, notFound: true, prime: false },
      { buybox_present: true, prime: "true" },
      { buybox_present: "yes", prime: true },
      null,
      undefined,
      "x",
      42,
      [],
    ]) expect(primeFromProductResult(bad)).toBeNull();
  });
});

describe("submitRequestResults → DepotProduct.isPrime", () => {
  beforeEach(() => {
    scanFindFirst.mockReset();
    scanUpdate.mockReset();
    depotUpdateMany.mockReset();
    scanFindFirst.mockResolvedValue({ attempts: 1, kind: "product", market: "UK", value: "B0TEST0001" });
    scanUpdate.mockResolvedValue({});
    depotUpdateMany.mockResolvedValue({ count: 1 });
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  it("güvenilir Prime → asin + pazar ile depoyu günceller", async () => {
    const out = await submitRequestResults(agent, [{ id: "r1", ok: true, result: { buybox_present: true, prime: true } }]);
    expect(out.done).toBe(1);
    expect(depotUpdateMany).toHaveBeenCalledWith({ where: { asin: "B0TEST0001", amazonMarket: "UK" }, data: { isPrime: true, deliveryDays: null } });
  });

  it("teslim günü varsa Prime ile aynı tek updateMany çağrısına ekler", async () => {
    await submitRequestResults(agent, [{ id: "r1", ok: true, result: { buybox_present: true, prime: true, delivery_text: "Tomorrow", scanned_at: "2026-12-27T18:00:00Z" } }]);
    expect(depotUpdateMany).toHaveBeenCalledTimes(1);
    expect(depotUpdateMany).toHaveBeenCalledWith({ where: { asin: "B0TEST0001", amazonMarket: "UK" }, data: { isPrime: true, deliveryDays: 1 } });
  });

  it("teslim günü sonucu güvenilmezse yine yalnız eski Prime alanını yazar", async () => {
    await submitRequestResults(agent, [{ id: "r1", ok: true, result: { buybox_present: true, prime: true, redirected: true, delivery_text: "Tomorrow" } }]);
    expect(depotUpdateMany).toHaveBeenCalledWith({ where: { asin: "B0TEST0001", amazonMarket: "UK" }, data: { isPrime: true } });
  });

  it("buy-box yoksa depoya dokunmaz (null kalır) ama sonuç kaydedilir", async () => {
    const out = await submitRequestResults(agent, [{ id: "r1", ok: true, result: { buybox_present: false, prime: false } }]);
    expect(out.done).toBe(1);
    expect(depotUpdateMany).not.toHaveBeenCalled();
  });

  it("bozuk sonuç JSON'u gönderimi düşürmez", async () => {
    const out = await submitRequestResults(agent, [{ id: "r1", ok: true, result: "çöp" }, { id: "r2", ok: true }]);
    expect(out.done).toBe(2);
    expect(depotUpdateMany).not.toHaveBeenCalled();
  });

  it("ok=false ve keyword türü depoya dokunmaz", async () => {
    await submitRequestResults(agent, [{ id: "r1", ok: false, error: "x" }]);
    scanFindFirst.mockResolvedValue({ attempts: 1, kind: "keyword", market: "US", value: "garden hose" });
    await submitRequestResults(agent, [{ id: "r2", ok: true, result: { buybox_present: true, prime: true } }]);
    expect(depotUpdateMany).not.toHaveBeenCalled();
  });

  it("depo yazımı hata verse bile gönderim başarılı döner", async () => {
    depotUpdateMany.mockRejectedValue(new Error("db"));
    const out = await submitRequestResults(agent, [{ id: "r1", ok: true, result: { buybox_present: true, prime: false } }]);
    expect(out.done).toBe(1);
    expect(console.warn).toHaveBeenCalled();
  });
});
