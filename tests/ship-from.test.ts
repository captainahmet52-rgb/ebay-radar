import { describe, it, expect } from "vitest";
import {
  resolveShipFrom,
  parseShipFromMode,
  classifyPublishError,
  usTestCooldown,
  pickOfferLocationKey,
  needsSetupBackfill,
} from "@/lib/ebay/ship-from";
import { TR_LOCATION_KEY, buildTrLocation, buildTrLocationWithPostal } from "@/lib/ebay/policy-defaults";

describe("resolveShipFrom", () => {
  it("us modu her zaman US", () => {
    expect(resolveShipFrom({ shipFromMode: "us", canListFromUs: null })).toBe("US");
    expect(resolveShipFrom({ shipFromMode: "us", canListFromUs: false })).toBe("US");
  });
  it("tr modu her zaman TR", () => {
    expect(resolveShipFrom({ shipFromMode: "tr", canListFromUs: true })).toBe("TR");
  });
  it("own modu her zaman OWN", () => {
    expect(resolveShipFrom({ shipFromMode: "own", canListFromUs: true })).toBe("OWN");
  });
  it("auto: yalnız test kesin true ise US", () => {
    expect(resolveShipFrom({ shipFromMode: "auto", canListFromUs: true })).toBe("US");
    expect(resolveShipFrom({ shipFromMode: "auto", canListFromUs: false })).toBe("TR");
    expect(resolveShipFrom({ shipFromMode: "auto", canListFromUs: null })).toBe("TR");
  });
  it("bilinmeyen mod auto gibi davranır", () => {
    expect(resolveShipFrom({ shipFromMode: "garip", canListFromUs: true })).toBe("US");
    expect(resolveShipFrom({ shipFromMode: "garip", canListFromUs: null })).toBe("TR");
  });
});

describe("parseShipFromMode", () => {
  it("geçerli değerleri kabul eder, diğerlerini null döner", () => {
    expect(parseShipFromMode("auto")).toBe("auto");
    expect(parseShipFromMode("us")).toBe("us");
    expect(parseShipFromMode("tr")).toBe("tr");
    expect(parseShipFromMode("own")).toBe("own");
    expect(parseShipFromMode("US")).toBeNull();
    expect(parseShipFromMode(5)).toBeNull();
  });
});

describe("pickOfferLocationKey", () => {
  it("US seçilince ABD anahtarı", () => {
    expect(pickOfferLocationKey("US", { us: "LEAN-EBAY_US", tr: "LEAN-TR" })).toBe("LEAN-EBAY_US");
  });
  it("TR seçilince TR anahtarı; TR yoksa null (sessizce US'ye düşmez)", () => {
    expect(pickOfferLocationKey("TR", { us: "LEAN-EBAY_US", tr: "LEAN-TR" })).toBe("LEAN-TR");
    expect(pickOfferLocationKey("TR", { us: "LEAN-EBAY_US", tr: null })).toBeNull();
  });
  it("OWN seçilince yalnız kendi adres anahtarı; eksikse null", () => {
    expect(pickOfferLocationKey("OWN", { us: "LEAN-EBAY_US", tr: "LEAN-TR", own: "LEAN-OWN-abc" })).toBe("LEAN-OWN-abc");
    expect(pickOfferLocationKey("OWN", { us: "LEAN-EBAY_US", tr: "LEAN-TR", own: null })).toBeNull();
  });
});

describe("classifyPublishError", () => {
  const wrap = (errors: unknown[]) =>
    `eBay API hatası [POST /sell/inventory/v1/offer/1/publish]: 400 Bad Request — ${JSON.stringify({ errors })}`;

  it("konum/ülke kısıtı reddini yakalar ve errorId döner", () => {
    const r = classifyPublishError(
      wrap([
        {
          errorId: 25002,
          domain: "API_INVENTORY",
          category: "REQUEST",
          message: "The item location country is not allowed for this seller.",
        },
      ])
    );
    expect(r).toMatchObject({ kind: "location_rejected", errorId: 25002 });
  });
  it("satıcı kayıtlı ülkesi ile ürün konumu uyuşmazlığını yakalar", () => {
    const r = classifyPublishError(
      wrap([{ errorId: 25002, message: "Items cannot be listed from this location because the seller is not registered in that country." }])
    );
    expect(r.kind).toBe("location_rejected");
  });
  it("kategori / aspect hatası location_rejected DEĞİL", () => {
    expect(classifyPublishError(wrap([{ errorId: 25005, message: "Invalid category ID." }])).kind).toBe("other");
    expect(classifyPublishError(wrap([{ errorId: 25002, message: "The item specific Brand is missing." }])).kind).toBe("other");
  });
  it("konum bulunamadı/devre dışı gibi bizim yapılandırma hatası location_rejected DEĞİL", () => {
    expect(classifyPublishError(wrap([{ errorId: 25804, message: "Merchant location not found." }])).kind).toBe("other");
    expect(classifyPublishError(wrap([{ errorId: 25002, message: "The inventory location is disabled." }])).kind).toBe("other");
  });
  it("kargo politikası ile konum bölgesi uyuşmazlığı reddedilme sayılmaz", () => {
    const r = classifyPublishError(
      wrap([{ errorId: 25002, message: "Item location does not match the shipping region in the fulfillment policy." }])
    );
    expect(r.kind).toBe("other");
  });
  it("token / ağ / boş hata other", () => {
    expect(classifyPublishError("eBay API hatası [GET x]: 401 Unauthorized — {\"errors\":[{\"errorId\":1001,\"message\":\"Invalid access token\"}]}").kind).toBe("other");
    expect(classifyPublishError(new Error("fetch failed")).kind).toBe("other");
    expect(classifyPublishError(undefined).kind).toBe("other");
  });
  it("yalnızca uyarıları (warnings) dikkate almaz", () => {
    const msg = `eBay API hatası: 400 — ${JSON.stringify({
      errors: [{ errorId: 25002, message: "Invalid price." }],
      warnings: [{ message: "item location not allowed" }],
    })}`;
    expect(classifyPublishError(msg).kind).toBe("other");
  });
  it("Error nesnesini de kabul eder", () => {
    const e = new Error(wrap([{ errorId: 25002, longMessage: "Listing from this item location is not permitted for your account." }]));
    expect(classifyPublishError(e).kind).toBe("location_rejected");
  });
});

describe("usTestCooldown", () => {
  const now = new Date("2026-12-12T12:00:00Z");
  it("hiç test yoksa serbest", () => {
    expect(usTestCooldown(null, now)).toEqual({ allowed: true, retryAfterMs: 0 });
  });
  it("24 saatten az ise engel + kalan süre", () => {
    const r = usTestCooldown(new Date("2026-12-12T00:00:00Z"), now);
    expect(r.allowed).toBe(false);
    expect(r.retryAfterMs).toBe(12 * 3600 * 1000);
  });
  it("24 saat geçince serbest", () => {
    expect(usTestCooldown(new Date("2026-12-11T11:59:00Z"), now).allowed).toBe(true);
  });
});

describe("needsSetupBackfill", () => {
  const now = new Date("2026-12-12T12:00:00Z");
  const full = { merchantLocationKeyTr: "LEAN-TR" };
  it("TR konum ve yakın kontrol tamamsa gerekmez", () => {
    expect(needsSetupBackfill({ ...full, policiesCheckedAt: null }, now)).toBe(false);
  });
  it("TR konum yoksa ve hiç kontrol edilmediyse gerekir", () => {
    expect(needsSetupBackfill({ ...full, merchantLocationKeyTr: null, policiesCheckedAt: null }, now)).toBe(true);
  });
  it("TR konum yok ama son kontrol <24s ise beklenir", () => {
    expect(needsSetupBackfill({ ...full, merchantLocationKeyTr: null, policiesCheckedAt: new Date("2026-12-12T08:00:00Z") }, now)).toBe(false);
  });
  it("TR konum yok, son kontrol >24s ise gerekir", () => {
    expect(needsSetupBackfill({ ...full, merchantLocationKeyTr: null, policiesCheckedAt: new Date("2026-12-10T08:00:00Z") }, now)).toBe(true);
  });
});

describe("TR depo konumu gövdesi", () => {
  it("anahtar eBay sınırlarına uyar", () => {
    expect(TR_LOCATION_KEY).toBe("LEAN-TR");
    expect(TR_LOCATION_KEY).toMatch(/^[A-Za-z0-9_-]{1,36}$/);
  });
  it("WAREHOUSE, ülke TR, şehir+eyalet çifti dolu", () => {
    const b = buildTrLocation();
    expect(b.locationTypes).toEqual(["WAREHOUSE"]);
    expect(b.location.address).toMatchObject({ country: "TR", city: "Istanbul", stateOrProvince: "Istanbul" });
    expect(b.merchantLocationStatus).toBe("ENABLED");
  });
  it("yedek gövde posta kodu ile", () => {
    expect(buildTrLocationWithPostal().location.address).toMatchObject({ country: "TR", postalCode: "34000" });
  });
});
