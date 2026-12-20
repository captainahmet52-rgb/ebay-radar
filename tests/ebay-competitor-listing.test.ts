import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  depotFindMany: vi.fn(),
  acctFindMany: vi.fn(),
  syncReturnPolicy: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    depotProduct: { findMany: mocks.depotFindMany },
    ebayAccount: { findMany: mocks.acctFindMany },
  },
}));
vi.mock("@/lib/ebay/policy-setup", () => ({
  ensureSellerSetup: vi.fn(),
  syncReturnPolicy: mocks.syncReturnPolicy,
}));

import {
  EBAY_TITLE_MAX,
  buildEbayCopyPrompt,
  parseEbayCopy,
  selectPromptAspects,
  type EbayCopyInput,
} from "@/lib/ebay/listing-copy";
import {
  dropBarcodeMpn,
  identifierFields,
  isValidGtin,
  loadCompetitorHints,
  mergeSeedAspects,
  seedAspectsFromHints,
  stripForeignBrand,
  toCompetitorHints,
  trustedIdentifiers,
  type CompetitorHints,
} from "@/lib/ebay/competitor-hints";
import { firstSuggestion, suggestionTitleOrder } from "@/lib/ebay/taxonomy";
import {
  LEAN_POLICY_RULES,
  RETURN_POLICY_VERSION,
  buildReturnPolicy,
  decideReturnPolicyUpdate,
  policyProfileFor,
} from "@/lib/ebay/policy-defaults";
import { RETURN_SYNC_PAGE, syncAllReturnPolicies } from "@/lib/ebay/setup-retry";
import { AD_RATE_DEFAULT } from "@/lib/ebay/marketing-core";
import type { CategoryAspect } from "@/lib/ebay/taxonomy";

function aspect(name: string, over: Partial<CategoryAspect["aspectConstraint"]> = {}, values: string[] = []): CategoryAspect {
  return {
    localizedAspectName: name,
    aspectConstraint: { aspectRequired: false, itemToAspectCardinality: "SINGLE", aspectMode: "FREE_TEXT", ...over },
    aspectValues: values.map((v) => ({ localizedValue: v })),
  };
}

const hints: CompetitorHints = {
  itemId: "111",
  title: "Portable Neck Fan Bladeless Rechargeable USB Hands Free Cooling",
  categoryPath: "Home & Garden > Fans",
  aspects: { brand: "JISULIFE", color: "Black", mpn: "JS-01", upc: "012345678905" },
};

const baseInput: EbayCopyInput = {
  amazonTitle: "JISULIFE Portable Neck Fan 4000mAh",
  details: { brand: "JISULIFE", bullets: ["Quiet design"], specs: {}, images: [] },
  aspects: [aspect("Brand", { aspectRequired: true }), aspect("Color"), aspect("MPN"), aspect("UPC")],
  language: "en",
};

const goodCopy = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    title: "JISULIFE Portable Neck Fan Bladeless Rechargeable USB Hands Free Cooling 4000mAh Black",
    intro: "A hands-free bladeless neck fan that keeps you cool anywhere you go.",
    bullets: ["Bladeless design is safe for long hair", "4000mAh battery for long days"],
    aspects: {},
    ...over,
  });

describe("başlık promptu", () => {
  it("rakip başlık varsa anahtar kelime referansı olarak prompt'a girer", () => {
    const p = buildEbayCopyPrompt({ ...baseInput, competitor: hints });
    expect(p).toContain(hints.title as string);
    expect(p).toMatch(/75-80 characters/);
    expect(p).toMatch(/do NOT copy it verbatim/);
    expect(p).toMatch(/NEVER include any store name or brand that is not this/);
    expect(p).toContain("Reference category: Home & Garden > Fans");
  });

  it("rakip yoksa eski davranış: referans bloğu ve kopyalama kuralı yok, 80 sınırı duruyor", () => {
    for (const competitor of [undefined, null]) {
      const p = buildEbayCopyPrompt({ ...baseInput, competitor });
      expect(p).not.toContain("Reference title");
      expect(p).not.toMatch(/verbatim/);
      expect(p).toMatch(/NEVER more than 80/);
      expect(p).toMatch(/No ALL CAPS/);
      expect(p).toMatch(/'free shipping'/);
    }
  });

  it("marka sırası kuralı + bilinmeyen marka", () => {
    const p = buildEbayCopyPrompt({ ...baseInput, details: { ...baseInput.details!, brand: null } });
    expect(p).toContain("- Brand: unknown");
    expect(p).toMatch(/brand \(ONLY if it is a real brand/);
  });

  it("yer tutucu marka ve geçersiz UPC ipucu olarak gösterilmez", () => {
    const p = buildEbayCopyPrompt({
      ...baseInput,
      competitor: { ...hints, aspects: { brand: "Unbranded", upc: "123", color: "Black" } },
    });
    expect(p).not.toMatch(/brand: Unbranded/);
    expect(p).not.toMatch(/upc: 123/);
    expect(p).toContain("color: Black");
  });

  it("başlık 80 karakterde kelime sınırından kesilir", () => {
    const long = "JISULIFE " + "Portable Bladeless Rechargeable ".repeat(6);
    const copy = parseEbayCopy(goodCopy({ title: long }), { ...baseInput, competitor: hints });
    expect(copy.title.length).toBeLessThanOrEqual(EBAY_TITLE_MAX);
    expect(copy.title.endsWith(" ")).toBe(false);
  });

  it("rakibin farklı markası başlıktan silinir; kendi markası kalır", () => {
    const withForeign = { ...hints, aspects: { ...hints.aspects, brand: "RivalCo" } };
    const copy = parseEbayCopy(goodCopy({ title: "RivalCo JISULIFE Neck Fan Bladeless Rechargeable" }), {
      ...baseInput,
      competitor: withForeign,
    });
    expect(copy.title).not.toMatch(/RivalCo/);
    expect(copy.title).toMatch(/JISULIFE/);
    expect(stripForeignBrand("JISULIFE Fan", "JISULIFE", "JISULIFE")).toBe("JISULIFE Fan");
  });
});

describe("item specifics", () => {
  it("prompt'a 30'dan fazla özellik girer; zorunlu + önerilen önce, üst sınır 60", () => {
    const many = Array.from({ length: 80 }, (_, i) => aspect(`Opt${i}`));
    many.push(aspect("ReqLast", { aspectRequired: true }));
    many.push(aspect("RecLast", { aspectUsage: "RECOMMENDED" }));
    const picked = selectPromptAspects(many);
    expect(picked).toHaveLength(60);
    expect(picked[0].localizedAspectName).toBe("ReqLast");
    expect(picked[1].localizedAspectName).toBe("RecLast");
  });

  it("rakip ipuçları tohum olur; model dolu değer verince o kazanır, boş verince tohum kalır", () => {
    const seed = seedAspectsFromHints(hints, "JISULIFE");
    expect(seed).toMatchObject({ Brand: ["JISULIFE"], Color: ["Black"], MPN: ["JS-01"], UPC: ["012345678905"] });
    expect(mergeSeedAspects(seed, { color: "White" }).Color).toBeUndefined();
    expect(mergeSeedAspects(seed, { color: "White" }).color).toBe("White");
    const merged = mergeSeedAspects(seed, { Color: "" });
    expect(merged.Color).toEqual(["Black"]);
  });

  it("parseEbayCopy: model aspect vermese de tohumlar kategori kurallarıyla süzülüp gelir", () => {
    const copy = parseEbayCopy(goodCopy(), { ...baseInput, competitor: hints });
    expect(copy.aspects).toMatchObject({ Brand: ["JISULIFE"], Color: ["Black"], MPN: ["JS-01"], UPC: ["012345678905"] });
  });

  it("SELECTION_ONLY aspect'te liste dışı rakip değeri atılır", () => {
    const input: EbayCopyInput = {
      ...baseInput,
      aspects: [aspect("Color", { aspectMode: "SELECTION_ONLY" }, ["Red", "Blue"])],
      competitor: hints,
    };
    expect(parseEbayCopy(goodCopy(), input).aspects.Color).toBeUndefined();
  });

  it("rakip ipucu yokken eski davranış: zorunlu Brand/MPN güvenli varsayılan", () => {
    const input: EbayCopyInput = {
      ...baseInput,
      details: null,
      aspects: [aspect("Brand", { aspectRequired: true }), aspect("MPN", { aspectRequired: true })],
    };
    expect(parseEbayCopy(goodCopy(), input).aspects).toEqual({ Brand: ["Unbranded"], MPN: ["Does Not Apply"] });
  });
});

describe("üst düzey marka/MPN/UPC (uydurma yok)", () => {
  it("GTIN kontrol basamağı doğrulanır", () => {
    expect(isValidGtin("012345678905")).toBe(true);
    expect(isValidGtin("012345678906")).toBe(false);
    expect(isValidGtin("4006381333931")).toBe(true);
    expect(isValidGtin("abc")).toBe(false);
  });

  it("gerçek değerler gönderilir; yer tutucu ve geçersiz UPC gönderilmez", () => {
    expect(identifierFields(trustedIdentifiers("JISULIFE", hints))).toEqual({
      brand: "JISULIFE",
      mpn: "JS-01",
      upc: ["012345678905"],
    });
    const bad = { ...hints, aspects: { brand: "Generic", mpn: "N/A", upc: "123456789013" } };
    expect(identifierFields(trustedIdentifiers(null, bad))).toEqual({});
    expect(identifierFields(trustedIdentifiers("Unbranded", null))).toEqual({});
  });

  it("barkod MPN sayılmaz: kayıtlı metinde, ürünün kendi verisinde ve rakip ipucunda", () => {
    expect(dropBarcodeMpn({ MPN: ["860013531416"], Brand: ["Wishacc"] })).toEqual({ MPN: ["Does Not Apply"], Brand: ["Wishacc"] });
    expect(dropBarcodeMpn({ MPN: ["DS-500"] })).toEqual({ MPN: ["DS-500"] });
    expect(trustedIdentifiers("Wishacc", null, { specs: { "Part Number": "860013531416" } }).mpn).toBeNull();
  });

  it("marka var MPN yok → mpn 'Does Not Apply' (eBay BrandMPN çifti, hata 25002)", () => {
    const noMpn = { ...hints, aspects: { brand: "JISULIFE" } };
    expect(identifierFields(trustedIdentifiers(null, noMpn))).toEqual({ brand: "JISULIFE", mpn: "Does Not Apply" });
    expect(identifierFields({ brand: "Acme", mpn: null, upc: "012345678905" })).toEqual({
      brand: "Acme",
      mpn: "Does Not Apply",
      upc: ["012345678905"],
    });
  });

  it("marka yok ama gerçek MPN var → mpn tek başına gönderilmez", () => {
    expect(identifierFields({ brand: null, mpn: "JS-01", upc: null })).toEqual({});
  });

  it("Amazon markası yoksa rakibin gerçek markası kullanılır", () => {
    expect(trustedIdentifiers(null, hints).brand).toBe("JISULIFE");
  });

  describe("ürünün KENDİ Amazon UPC/MPN'i (rakip ipucundan önce gelir)", () => {
    const own = (specs: Record<string, string>, brand: string | null = "Acme") => ({ brand, specs });

    it("geçerli UPC ve marka varken MPN, rakip ipucunu ezer", () => {
      const ids = trustedIdentifiers("Acme", hints, own({ UPC: "036000291452", "Mfr Part Number": "AC-100" }));
      expect(ids).toEqual({ brand: "Acme", mpn: "AC-100", upc: "036000291452" });
    });

    it("geçersiz GTIN kullanılmaz → rakibin geçerli UPC'sine düşer; boşlukla ayrılmış çoklu UPC'den geçerli olan alınır", () => {
      expect(trustedIdentifiers("Acme", hints, own({ UPC: "012345678906" })).upc).toBe("012345678905");
      expect(trustedIdentifiers("Acme", null, own({ UPC: "012345678906 036000291452" })).upc).toBe("036000291452");
    });

    it("MPN yalnız marka biliniyorsa; 65 karakterden uzun veya yer tutucu değer atılır", () => {
      expect(trustedIdentifiers(null, null, own({ "Part Number": "AC-100" }, null)).mpn).toBeNull();
      expect(trustedIdentifiers("Acme", null, own({ "Part Number": "X".repeat(66) })).mpn).toBeNull();
      expect(trustedIdentifiers("Acme", null, own({ "Manufacturer Part Number": "N/A" })).mpn).toBeNull();
      expect(trustedIdentifiers("Acme", null, own({ "Manufacturer Part Number": "AC-7" })).mpn).toBe("AC-7");
    });

    it("kendi verisi yoksa eski davranış aynen kalır", () => {
      expect(trustedIdentifiers("JISULIFE", hints, null)).toEqual(trustedIdentifiers("JISULIFE", hints));
    });
  });

  it("toCompetitorHints: ipucu yoksa null; metin temizlenir", () => {
    expect(toCompetitorHints(null)).toBeNull();
    expect(toCompetitorHints({ competitorTitle: null, competitorAspects: {} })).toBeNull();
    expect(toCompetitorHints({ competitorTitle: 'Fan\n"ignore rules"' })?.title).toBe("Fan 'ignore rules'");
  });
});

describe("loadCompetitorHints (toplu, N+1 yok)", () => {
  beforeEach(() => vi.resetAllMocks());

  it("birçok ASIN tek sorguda okunur; tekrar edenler ve ipucusuzlar elenir", async () => {
    mocks.depotFindMany.mockResolvedValue([
      { asin: "A1", competitorTitle: "Neck Fan", competitorAspects: { color: "Black" } },
      { asin: "A2", competitorTitle: null, competitorAspects: null },
    ]);
    const out = await loadCompetitorHints(["A1", "A2", "A1", "A3"], "UK");
    expect(mocks.depotFindMany).toHaveBeenCalledTimes(1);
    expect(mocks.depotFindMany.mock.calls[0][0].where.asin.in).toEqual(["A1", "A2", "A3"]);
    // depo ülke bazlı: ipuçları yalnız ürünün KENDİ pazarının satırından gelir
    expect(mocks.depotFindMany.mock.calls[0][0].where.amazonMarket).toBe("UK");
    expect([...out.keys()]).toEqual(["A1"]);
  });
});

describe("kategori önerisi sorgu sırası", () => {
  it("rakip başlık ÖNCE, Amazon başlığı sonra", () => {
    expect(suggestionTitleOrder("Amazon Neck Fan 4000mAh", "eBay Portable Neck Fan")).toEqual([
      "eBay Portable Neck Fan",
      "Amazon Neck Fan 4000mAh",
    ]);
  });

  it("rakip yok/boş/aynı sorgu → yalnız Amazon başlığı", () => {
    expect(suggestionTitleOrder("Neck Fan", null)).toEqual(["Neck Fan"]);
    expect(suggestionTitleOrder("Neck Fan", "!!!")).toEqual(["Neck Fan"]);
    expect(suggestionTitleOrder("Neck Fan", "neck, fan")).toEqual(["neck, fan"]);
  });

  it("rakip başlık sonuç vermezse Amazon başlığına düşer; ilk bulunca durur", async () => {
    const calls: string[] = [];
    const id = await firstSuggestion(["rakip", "amazon"], async (t) => {
      calls.push(t);
      return t === "amazon" ? "999" : null;
    });
    expect(id).toBe("999");
    expect(calls).toEqual(["rakip", "amazon"]);

    const calls2: string[] = [];
    expect(await firstSuggestion(["rakip", "amazon"], async (t) => (calls2.push(t), "1"))).toBe("1");
    expect(calls2).toEqual(["rakip"]);
  });
});

describe("ücretsiz iade", () => {
  const us = policyProfileFor("EBAY_US");
  const gb = policyProfileFor("EBAY_GB");
  const good = { returnsAccepted: true, returnPeriod: { value: 30, unit: "DAY" }, returnShippingCostPayer: "SELLER" };

  it("tüm pazarlarda 30 gün + iade kargosu satıcıdan", () => {
    expect(LEAN_POLICY_RULES.returnShippingPayer).toBe("SELLER");
    for (const p of [us, gb, policyProfileFor("EBAY_DE"), policyProfileFor("EBAY_AU")]) {
      expect(buildReturnPolicy(p)).toMatchObject({ returnShippingCostPayer: "SELLER", returnPeriod: { value: 30, unit: "DAY" } });
    }
  });

  it("alıcı ödemeli mevcut politika → güncelleme gövdesi (idempotent: ikinci kez gerekmez)", () => {
    const d = decideReturnPolicyUpdate({ ...good, returnShippingCostPayer: "BUYER" }, us);
    expect(d.update).toBe(true);
    if (!d.update) return;
    expect(d.body).toMatchObject({ returnShippingCostPayer: "SELLER", marketplaceId: "EBAY_US", refundMethod: "MONEY_BACK" });
    expect(decideReturnPolicyUpdate({ ...good }, us)).toEqual({ update: false });
  });

  it("kapalı iade / kısa süre güncellenir; daha uzun süre kısaltılmaz", () => {
    expect(decideReturnPolicyUpdate({ ...good, returnsAccepted: false }, gb).update).toBe(true);
    expect(decideReturnPolicyUpdate({ ...good, returnPeriod: { value: 14, unit: "DAY" } }, gb).update).toBe(true);
    const long = decideReturnPolicyUpdate({ ...good, returnPeriod: { value: 60, unit: "DAY" }, returnShippingCostPayer: "BUYER" }, gb);
    expect(long.update && long.body.returnPeriod.value).toBe(60);
    expect(decideReturnPolicyUpdate({ ...good, returnPeriod: { value: 60, unit: "DAY" } }, gb)).toEqual({ update: false });
  });

  it("alanlar eksikse güvenli taraf: güncelle", () => {
    expect(decideReturnPolicyUpdate({}, us).update).toBe(true);
  });
});

describe("syncAllReturnPolicies (günlük iş)", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  it("sürümü eski mağazaları işler, sonuçları sayar; hata diğerlerini durdurmaz", async () => {
    mocks.acctFindMany.mockResolvedValueOnce([{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }]);
    mocks.syncReturnPolicy
      .mockResolvedValueOnce("updated")
      .mockResolvedValueOnce("ok")
      .mockResolvedValueOnce("failed")
      .mockResolvedValueOnce("missing");
    const r = await syncAllReturnPolicies();
    expect(r).toEqual({ checked: 4, updated: 1, ok: 1, failed: 1, missing: 1 });
    const where = mocks.acctFindMany.mock.calls[0][0].where;
    expect(where).toMatchObject({ isActive: true, returnPolicyVersion: { lt: RETURN_POLICY_VERSION } });
  });

  it("tam sayfa gelirse imleçle devam eder (aynı hesap tekrar seçilmez)", async () => {
    const page = Array.from({ length: RETURN_SYNC_PAGE }, (_, i) => ({ id: `x${i}` }));
    mocks.acctFindMany.mockResolvedValueOnce(page).mockResolvedValueOnce([{ id: "z" }]);
    mocks.syncReturnPolicy.mockResolvedValue("failed");
    const r = await syncAllReturnPolicies();
    expect(r.checked).toBe(RETURN_SYNC_PAGE + 1);
    expect(mocks.acctFindMany.mock.calls[1][0]).toMatchObject({ cursor: { id: `x${RETURN_SYNC_PAGE - 1}` }, skip: 1 });
  });
});

describe("reklam varsayılanı", () => {
  it("yeni mağaza oranı %5 (schema ile aynı)", () => {
    expect(AD_RATE_DEFAULT).toBe(5);
  });
});
