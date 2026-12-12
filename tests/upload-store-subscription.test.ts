import { describe, expect, it, vi } from "vitest";
import {
  asStoreTier,
  fetchStoreTier,
  parseStoreSubscription,
  storeSubscriptionAdvice,
  tierFromLevel,
  STORE_FREE_LISTINGS,
} from "@/lib/ebay/store-subscription";

describe("parseStoreSubscription", () => {
  it("eBay'in belgelediği örnek yanıtı (Featured = Basic) tanır", () => {
    const res = {
      total: 1,
      subscriptions: [
        { marketplaceId: "EBAY_US", subscriptionId: "4***1", subscriptionLevel: "Featured", subscriptionType: "STORE_PLAN", term: { value: 12, unit: "MONTH" } },
      ],
    };
    expect(parseStoreSubscription(res)).toBe("BASIC");
  });

  it("tüm seviyeleri eşler", () => {
    expect(tierFromLevel("Starter")).toBe("STARTER");
    expect(tierFromLevel("Premium")).toBe("PREMIUM");
    expect(tierFromLevel("Anchor")).toBe("ANCHOR");
    expect(tierFromLevel("Enterprise")).toBe("ENTERPRISE");
    expect(tierFromLevel("Mystery")).toBeNull();
    expect(tierFromLevel(undefined)).toBeNull();
  });

  it("boş liste = mağaza paketi yok (NONE)", () => {
    expect(parseStoreSubscription({ total: 0, subscriptions: [] })).toBe("NONE");
    expect(parseStoreSubscription({})).toBe("NONE");
  });

  it("bozuk şekil veya tanınmayan seviye null (bilinmiyor)", () => {
    expect(parseStoreSubscription(null)).toBeNull();
    expect(parseStoreSubscription("x")).toBeNull();
    expect(parseStoreSubscription({ subscriptions: "yok" })).toBeNull();
    expect(parseStoreSubscription({ subscriptions: [{ subscriptionType: "STORE_PLAN", subscriptionLevel: "Zzz" }] })).toBeNull();
  });

  it("STORE_PLAN dışındaki abonelikleri yok sayar", () => {
    expect(parseStoreSubscription({ subscriptions: [{ subscriptionType: "OTHER", subscriptionLevel: "Premium" }] })).toBe("NONE");
  });
});

describe("fetchStoreTier", () => {
  it("başarılı okuma kademe + ücretsiz ilan hakkını döner", async () => {
    const client = { get: vi.fn().mockResolvedValue({ subscriptions: [{ subscriptionType: "STORE_PLAN", subscriptionLevel: "Premium" }] }) };
    expect(await fetchStoreTier(client as never)).toEqual({ tier: "PREMIUM", freeListings: 10000 });
    expect(client.get).toHaveBeenCalledWith("/sell/account/v1/subscription");
  });

  it("hata fırlatırsa null döner (fırlatmaz)", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const client = { get: vi.fn().mockRejectedValue(new Error("403")) };
    expect(await fetchStoreTier(client as never)).toBeNull();
    warn.mockRestore();
  });
});

describe("tablo + yardımcılar", () => {
  it("ücretsiz ilan tablosu belirtilen değerlerle aynı", () => {
    expect(STORE_FREE_LISTINGS).toEqual({ NONE: 250, STARTER: 250, BASIC: 1000, PREMIUM: 10000, ANCHOR: 25000, ENTERPRISE: 100000 });
  });
  it("asStoreTier bilinmeyeni null yapar", () => {
    expect(asStoreTier("BASIC")).toBe("BASIC");
    expect(asStoreTier("foo")).toBeNull();
    expect(asStoreTier(null)).toBeNull();
  });
});

describe("storeSubscriptionAdvice", () => {
  it("yetiyorsa 'yetiyor' der", () => {
    const a = storeSubscriptionAdvice(8, "STARTER", 250);
    expect(a?.monthly).toBe(240);
    expect(a?.overBy).toBe(0);
    expect(a?.textTr).toContain("Günde 8 ilan ayda ~240 eder");
    expect(a?.textTr).toContain("yetiyor");
  });

  it("aşıyorsa ekleme ücretini ve yeterli en küçük paketi söyler", () => {
    const a = storeSubscriptionAdvice(20, "STARTER", 250);
    expect(a?.monthly).toBe(600);
    expect(a?.overBy).toBe(350);
    expect(a?.sufficientTier).toBe("BASIC");
    expect(a?.textTr).toContain("ekleme ücreti");
    expect(a?.textTr).toContain("Basic");
  });

  it("geçersiz hedefte veya bilgi yokken null", () => {
    expect(storeSubscriptionAdvice(0, "BASIC", 1000)).toBeNull();
    expect(storeSubscriptionAdvice(5, null, null)).toBeNull();
  });
});
