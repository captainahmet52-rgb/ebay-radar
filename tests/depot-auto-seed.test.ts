import { describe, test, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({ applySeed: vi.fn() }));
vi.mock("@/lib/depot-seed-db", () => ({ applySeed: mocks.applySeed }));

import {
  AUTO_SEED_DEFAULT_LIMIT,
  parseAutoSeedConfig,
  runDepotAutoSeed,
} from "@/lib/depot-auto-seed";
import { SEED_MAX_LIMIT } from "@/lib/depot-seed";

const counts = (over: Record<string, number> = {}) => ({
  scannedRows: 10,
  candidateItems: 100,
  eligible: 40,
  alreadyInDepot: 5,
  veroSkipped: 2,
  wouldCreate: 33,
  ...over,
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "info").mockImplementation(() => {});
});

describe("parseAutoSeedConfig", () => {
  test("varsayılan: açık, limit 200", () => {
    expect(parseAutoSeedConfig({})).toEqual({ enabled: true, limit: 200 });
    expect(AUTO_SEED_DEFAULT_LIMIT).toBe(200);
  });

  test("DEPOT_AUTO_SEED_ENABLED=false kapatır (büyük/küçük harf ve boşluk önemsiz)", () => {
    expect(parseAutoSeedConfig({ DEPOT_AUTO_SEED_ENABLED: "false" }).enabled).toBe(false);
    expect(parseAutoSeedConfig({ DEPOT_AUTO_SEED_ENABLED: " FALSE " }).enabled).toBe(false);
    expect(parseAutoSeedConfig({ DEPOT_AUTO_SEED_ENABLED: "true" }).enabled).toBe(true);
    expect(parseAutoSeedConfig({ DEPOT_AUTO_SEED_ENABLED: "" }).enabled).toBe(true);
  });

  test("limit mevcut azami değere kırpılır", () => {
    expect(parseAutoSeedConfig({ DEPOT_AUTO_SEED_LIMIT: "999999" }).limit).toBe(SEED_MAX_LIMIT);
  });

  test("limit en az 1; kesirli sayı aşağı yuvarlanır", () => {
    expect(parseAutoSeedConfig({ DEPOT_AUTO_SEED_LIMIT: "0" }).limit).toBe(1);
    expect(parseAutoSeedConfig({ DEPOT_AUTO_SEED_LIMIT: "-5" }).limit).toBe(1);
    expect(parseAutoSeedConfig({ DEPOT_AUTO_SEED_LIMIT: "50.9" }).limit).toBe(50);
  });

  test("geçersiz limit varsayılana döner", () => {
    expect(parseAutoSeedConfig({ DEPOT_AUTO_SEED_LIMIT: "abc" }).limit).toBe(200);
    expect(parseAutoSeedConfig({ DEPOT_AUTO_SEED_LIMIT: "" }).limit).toBe(200);
  });
});

describe("runDepotAutoSeed", () => {
  test("kapalıysa seed çağrılmaz", async () => {
    const r = await runDepotAutoSeed({ DEPOT_AUTO_SEED_ENABLED: "false" });
    expect(mocks.applySeed).not.toHaveBeenCalled();
    expect(r).toMatchObject({ ran: false, created: 0 });
    expect(r.message).toContain("kapalı");
  });

  test("paylaşılan applySeed'i yapılandırılmış limitle çağırır", async () => {
    mocks.applySeed.mockResolvedValue({ created: 33, counts: counts(), selected: [], sample: [] });
    const r = await runDepotAutoSeed({ DEPOT_AUTO_SEED_LIMIT: "120" });
    expect(mocks.applySeed).toHaveBeenCalledTimes(1);
    expect(mocks.applySeed).toHaveBeenCalledWith(120);
    expect(r).toMatchObject({ ran: true, created: 33 });
    expect(r.message).toContain("eklenen=33");
  });

  test("varsayılan limit 200 ile çağrılır", async () => {
    mocks.applySeed.mockResolvedValue({ created: 1, counts: counts(), selected: [], sample: [] });
    await runDepotAutoSeed({});
    expect(mocks.applySeed).toHaveBeenCalledWith(200);
  });

  test("0 eklenirse sebebi: eklenti araması yok", async () => {
    mocks.applySeed.mockResolvedValue({
      created: 0,
      counts: counts({ scannedRows: 0, candidateItems: 0, eligible: 0, alreadyInDepot: 0, veroSkipped: 0, wouldCreate: 0 }),
      selected: [],
      sample: [],
    });
    const r = await runDepotAutoSeed({});
    expect(r.created).toBe(0);
    expect(r.message).toContain("0 eklendi");
    expect(r.message).toContain("bitmiş eklenti araması yok");
  });

  test("0 eklenirse sebebi: filtreyi geçen ürün yok", async () => {
    mocks.applySeed.mockResolvedValue({
      created: 0,
      counts: counts({ eligible: 0, alreadyInDepot: 0, veroSkipped: 0, wouldCreate: 0 }),
      selected: [],
      sample: [],
    });
    const r = await runDepotAutoSeed({});
    expect(r.message).toContain("filtresini geçmedi");
  });

  test("0 eklenirse sebebi: hepsi zaten depoda", async () => {
    mocks.applySeed.mockResolvedValue({
      created: 0,
      counts: counts({ eligible: 8, alreadyInDepot: 8, veroSkipped: 0, wouldCreate: 0 }),
      selected: [],
      sample: [],
    });
    const r = await runDepotAutoSeed({});
    expect(r.message).toContain("zaten depoda");
  });

  test("0 eklenirse sebebi: hepsi VeRO riskli", async () => {
    mocks.applySeed.mockResolvedValue({
      created: 0,
      counts: counts({ eligible: 6, alreadyInDepot: 2, veroSkipped: 4, wouldCreate: 0 }),
      selected: [],
      sample: [],
    });
    const r = await runDepotAutoSeed({});
    expect(r.message).toContain("VeRO");
  });

  test("seed hata verirse hata yukarı fırlar (BullMQ başarısız işaretler)", async () => {
    mocks.applySeed.mockRejectedValue(new Error("db down"));
    await expect(runDepotAutoSeed({})).rejects.toThrow("db down");
  });
});
