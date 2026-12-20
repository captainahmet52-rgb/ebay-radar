import { beforeEach, describe, expect, it, vi } from "vitest";

const findMany = vi.fn();
const createMany = vi.fn();
const update = vi.fn();

vi.mock("@/lib/prisma", () => ({
  prisma: {
    depotProduct: {
      findMany: (...a: unknown[]) => findMany(...a),
      createMany: (...a: unknown[]) => createMany(...a),
      update: (...a: unknown[]) => update(...a),
    },
  },
}));

// api-helpers next-auth'u çeker (vitest'te çözülmez): yalnız requireCron'un geçişli hâli.
vi.mock("@/lib/api-helpers", () => ({
  requireCron: (handler: (req: unknown) => unknown) => (req: unknown) => handler(req),
}));

import { POST } from "@/app/api/depot/intake/route";

const SECRET = "test-secret";

function call(products: unknown[]) {
  const req = new Request("http://localhost/api/depot/intake", {
    method: "POST",
    headers: { authorization: `Bearer ${SECRET}`, "content-type": "application/json" },
    body: JSON.stringify({ products }),
  });
  return POST(req as never);
}

beforeEach(() => {
  process.env.CRON_SECRET = SECRET;
  findMany.mockReset();
  createMany.mockReset();
  update.mockReset();
  findMany.mockResolvedValue([]);
  createMany.mockResolvedValue({ count: 0 });
  update.mockResolvedValue({});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("POST /api/depot/intake: satış kanıtı kapısı", () => {
  it("soldCount null/0/eksik ürün oluşturulmaz; yanıtta unproven döner", async () => {
    const res = await call([
      { asin: "B0PROVEN001", soldCount: 3 },
      { asin: "B0NULLSOLD1", soldCount: null },
      { asin: "B0ZEROSOLD1", soldCount: 0 },
      { asin: "B0NOFIELD01" },
    ]);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, created: 1, updated: 0, skipped: 0, unproven: 3, risky: 0 });
    expect(createMany).toHaveBeenCalledTimes(1);
    const data = createMany.mock.calls[0][0].data as { asin: string }[];
    expect(data.map((d) => d.asin)).toEqual(["B0PROVEN001"]);
  });

  it("hepsi kanıtsızsa 400 DEĞİL 200 döner, DB'ye hiç dokunulmaz", async () => {
    const res = await call([
      { asin: "B0NULLSOLD1", soldCount: null },
      { asin: "B0ZEROSOLD1", soldCount: 0 },
    ]);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, created: 0, updated: 0, skipped: 0, unproven: 2, risky: 0 });
    expect(findMany).not.toHaveBeenCalled();
    expect(createMany).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it("depoda zaten olan ASIN kanıtsızsa GÜNCELLENMEZ", async () => {
    findMany.mockResolvedValue([{ asin: "B0EXISTING01", amazonMarket: "US" }]);
    const res = await call([
      { asin: "B0EXISTING01", soldCount: 0 },
      { asin: "B0EXISTING02", soldCount: 5 },
    ]);
    const body = await res.json();
    expect(body).toMatchObject({ created: 1, updated: 0, unproven: 1 });
    expect(update).not.toHaveBeenCalled();
  });

  it("kanıtlı mevcut ASIN güncellenir (davranış korunur)", async () => {
    findMany.mockResolvedValue([{ asin: "B0EXISTING01", amazonMarket: "US" }]);
    const res = await call([{ asin: "B0EXISTING01", soldCount: 2 }]);
    expect(await res.json()).toMatchObject({ created: 0, updated: 1, unproven: 0 });
    expect(update).toHaveBeenCalledTimes(1);
  });

  it("şemayı geçemeyen ürün skipped, kanıtsız ürün unproven sayılır (ayrı sayaçlar)", async () => {
    const res = await call([
      { asin: "x" }, // şema hatası (asin çok kısa)
      { asin: "B0ZEROSOLD1", soldCount: 0 },
      { asin: "B0PROVEN001", soldCount: 1 },
    ]);
    expect(await res.json()).toEqual({ ok: true, created: 1, updated: 0, skipped: 1, unproven: 1, risky: 0 });
  });

  it("tüm ürünler şema hatası → eski davranış 400 korunur", async () => {
    const res = await call([{ asin: "x" }]);
    expect(res.status).toBe(400);
  });

  it("riskli (gıda/medikal) ürün ne oluşur ne güncellenir; risky sayılır", async () => {
    findMany.mockResolvedValue([{ asin: "B0RISKYEXI1", amazonMarket: "US" }]);
    const res = await call([
      { asin: "B0RISKYNEW1", soldCount: 5, title: "Spicy Premium Fermented Kimchi Napa Cabbage [ FUN SIZE Pouch Pack of 8]" },
      { asin: "B0RISKYEXI1", soldCount: 5, title: "Zinc Oxide Eugenol Dental Cement Kit | Instant Tooth Repair" },
      { asin: "B0RISKYCAT1", soldCount: 5, title: "Mystery Box", competitorCategoryPath: "Food & Beverages > Snacks" },
      { asin: "B0HARMLESS1", soldCount: 5, title: "Food Storage Containers with Lids" },
    ]);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, created: 1, updated: 0, skipped: 0, unproven: 0, risky: 3 });
    const data = createMany.mock.calls[0][0].data as { asin: string }[];
    expect(data.map((d) => d.asin)).toEqual(["B0HARMLESS1"]);
    expect(update).not.toHaveBeenCalled();
  });

  it("hepsi riskliyse 400 DEĞİL 200 döner, DB'ye dokunulmaz", async () => {
    const res = await call([{ asin: "B0RISKYNEW1", soldCount: 5, title: "Kimchi 8 pack" }]);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, created: 0, updated: 0, skipped: 0, unproven: 0, risky: 1 });
    expect(findMany).not.toHaveBeenCalled();
    expect(createMany).not.toHaveBeenCalled();
  });

  it("kanıtsız ürünler için tek console.warn satırı yazar (ASIN başına değil)", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    warn.mockClear();
    await call([
      { asin: "B0ZEROSOLD1", soldCount: 0 },
      { asin: "B0ZEROSOLD2", soldCount: null },
      { asin: "B0ZEROSOLD3" },
    ]);
    const unprovenLines = warn.mock.calls.filter((c) => String(c[0]).includes("kanıt"));
    expect(unprovenLines).toHaveLength(1);
    expect(JSON.stringify(unprovenLines[0])).not.toContain("B0ZEROSOLD1");
  });
});
