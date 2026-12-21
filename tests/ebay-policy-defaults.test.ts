import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/ebay/policy-setup", () => ({ ensureSellerSetup: vi.fn() }));

import {
  MARKET_POLICY_PROFILES,
  POLICY_NAMES,
  buildFulfillmentPolicy,
  buildLocation,
  buildPaymentPolicy,
  buildReturnPolicy,
  leanLocationKey,
  pickFulfillmentPolicyId,
  pickShippingService,
  policyProfileFor,
  type ShippingServiceInfo,
} from "@/lib/ebay/policy-defaults";
import { parseShippingServiceDetails } from "@/lib/ebay/trading-parser";
import { isSetupComplete, needsFastPolicyBackfill } from "@/lib/ebay/account";
import { normalizeEbayMarketplaceId, resolveEbayMarketplace } from "@/lib/ebay-markets";

function svc(code: string, over: Partial<ShippingServiceInfo> = {}): ShippingServiceInfo {
  return { code, international: false, validForSelling: true, serviceTypes: ["Flat"], category: "STANDARD", ...over };
}

describe("pazar profilleri", () => {
  it("ABD, UK, AU ayrı ülke/para birimi ile tanımlı", () => {
    expect(policyProfileFor("EBAY_US")).toMatchObject({ currency: "USD", location: { country: "US" } });
    expect(policyProfileFor("EBAY_GB")).toMatchObject({ currency: "GBP", location: { country: "GB" } });
    expect(policyProfileFor("EBAY_AU")).toMatchObject({ currency: "AUD", location: { country: "AU" } });
  });

  it("bilinmeyen pazarda hata", () => {
    expect(() => policyProfileFor("EBAY_XX")).toThrow();
  });

  it("AU artık ABD'ye düşmüyor", () => {
    expect(normalizeEbayMarketplaceId("EBAY_AU")).toBe("EBAY_AU");
    expect(resolveEbayMarketplace("EBAY_AU").currency).toBe("AUD");
  });

  it("her desteklenen eBay pazarının politika profili var", () => {
    for (const key of ["EBAY_US", "EBAY_GB", "EBAY_DE", "EBAY_AU"]) {
      expect(MARKET_POLICY_PROFILES[key]).toBeDefined();
    }
  });
});

describe("politika gövdeleri", () => {
  const gb = policyProfileFor("EBAY_GB");

  it("kargo: yurt içi, ücretsiz, pazarın para birimi", () => {
    const body = buildFulfillmentPolicy(gb, "UK_OtherCourier48");
    expect(body.name).toBe(POLICY_NAMES.fulfillment);
    expect(body.marketplaceId).toBe("EBAY_GB");
    const s = body.shippingOptions[0].shippingServices[0];
    expect(s).toMatchObject({ shippingServiceCode: "UK_OtherCourier48", freeShipping: true });
    expect(s.shippingCost.currency).toBe("GBP");
    expect(body.shippingOptions[0].optionType).toBe("DOMESTIC");
  });

  it("iade: 30 gün; refundMethod yalnız ABD'de", () => {
    expect(buildReturnPolicy(gb)).not.toHaveProperty("refundMethod");
    expect(buildReturnPolicy(policyProfileFor("EBAY_US"))).toMatchObject({
      returnsAccepted: true,
      returnPeriod: { value: 30, unit: "DAY" },
      refundMethod: "MONEY_BACK",
    });
  });

  it("ödeme: hemen ödeme", () => {
    expect(buildPaymentPolicy(gb)).toMatchObject({ immediatePay: true, marketplaceId: "EBAY_GB" });
  });

  it("depo: o ülkede, WAREHOUSE", () => {
    const loc = buildLocation(policyProfileFor("EBAY_AU"));
    expect(loc.location.address.country).toBe("AU");
    expect(loc.locationTypes).toEqual(["WAREHOUSE"]);
    expect(leanLocationKey("EBAY_AU")).toBe("LEAN-EBAY_AU");
  });
});

describe("pickShippingService", () => {
  const au = policyProfileFor("EBAY_AU");

  it("tercih listesindeki geçerli kodu seçer", () => {
    expect(pickShippingService(au, [svc("AU_Express"), svc("AU_Regular")])).toBe("AU_Regular");
  });

  it("uluslararası / geçersiz / yurt dışından servisleri atlar", () => {
    const out = pickShippingService(au, [
      svc("AU_StandardDelivery", { international: true }),
      svc("AU_Regular", { validForSelling: false }),
      svc("AU_StandardDeliveryFromOutsideAU"),
      svc("AU_SomeCourier"),
    ]);
    expect(out).toBe("AU_SomeCourier");
  });

  it("tercih yoksa STANDARD kategorisini EXPEDITED'e tercih eder", () => {
    expect(
      pickShippingService(au, [svc("AU_Fast", { category: "EXPEDITED" }), svc("AU_Normal", { category: "STANDARD" })])
    ).toBe("AU_Normal");
  });

  it("liste boşsa tercih listesinin ilki", () => {
    expect(pickShippingService(au, [])).toBe(au.preferredServices[0]);
  });

  it("ABD'de EXPEDITED servisi STANDARD servisine tercih eder", () => {
    expect(pickShippingService(policyProfileFor("EBAY_US"), [
      svc("ShippingMethodStandard"), svc("ShippingMethodExpress", { category: "EXPEDITED" }),
    ])).toBe("ShippingMethodExpress");
  });
});

describe("parseShippingServiceDetails", () => {
  it("GeteBayDetails yanıtını ayrıştırır", () => {
    const xml = `<?xml version="1.0"?><GeteBayDetailsResponse xmlns="urn:ebay:apis:eBLBaseComponents">
      <Ack>Success</Ack>
      <ShippingServiceDetails><ShippingService>UK_OtherCourier48</ShippingService>
        <ValidForSellingFlow>true</ValidForSellingFlow><ServiceType>Flat</ServiceType>
        <ShippingCategory>STANDARD</ShippingCategory></ShippingServiceDetails>
      <ShippingServiceDetails><ShippingService>UK_IntlTrackedPostage</ShippingService>
        <InternationalService>true</InternationalService><ValidForSellingFlow>true</ValidForSellingFlow>
        <ServiceType>Flat</ServiceType><ServiceType>Calculated</ServiceType></ShippingServiceDetails>
    </GeteBayDetailsResponse>`;
    const out = parseShippingServiceDetails(xml);
    expect(out).toHaveLength(2);
    expect(out[0]).toEqual({
      code: "UK_OtherCourier48",
      international: false,
      validForSelling: true,
      serviceTypes: ["Flat"],
      category: "STANDARD",
    });
    expect(out[1].international).toBe(true);
    expect(out[1].serviceTypes).toEqual(["Flat", "Calculated"]);
  });

  it("Failure → boş liste", () => {
    expect(parseShippingServiceDetails("<GeteBayDetailsResponse><Ack>Failure</Ack></GeteBayDetailsResponse>")).toEqual([]);
  });
});

describe("isSetupComplete", () => {
  const full = {
    marketplace: "EBAY_GB",
    fulfillmentPolicyId: "f",
    paymentPolicyId: "p",
    returnPolicyId: "r",
    merchantLocationKey: "LEAN-EBAY_GB",
  };

  it("bizim pazar anahtarımız + üç politika → tam", () => {
    expect(isSetupComplete(full)).toBe(true);
  });

  it("eski (ABD'den okunmuş) kayıt → yeniden kurulur", () => {
    expect(isSetupComplete({ ...full, merchantLocationKey: "old-key" })).toBe(false);
    expect(isSetupComplete({ ...full, merchantLocationKey: "LEAN-EBAY_US" })).toBe(false);
    expect(isSetupComplete({ ...full, returnPolicyId: null })).toBe(false);
  });
});

describe("buildSuggestionQuery", () => {
  it("sembolleri atar, ilk 8 kelimeyi küçük harfle alır", async () => {
    const { buildSuggestionQuery } = await import("@/lib/ebay/taxonomy");
    expect(buildSuggestionQuery("Portable Neck Fan, Bladeless (USB) - 4000mAh Rechargeable Mini Fan for Travel Office"))
      .toBe("portable neck fan bladeless usb 4000mah rechargeable mini");
    expect(buildSuggestionQuery("!!!")).toBe("");
  });
});

describe("kargo politikası: standart ve hızlı (Prime) 2 gün", () => {
  const us = policyProfileFor("EBAY_US");

  it("standart: 2 gün, 'Lean Automation - Shipping'", () => {
    const body = buildFulfillmentPolicy(us, "UPSGround");
    expect(body.name).toBe("Lean Automation - Shipping");
    expect(body.handlingTime).toEqual({ value: 2, unit: "DAY" });
  });

  it("hızlı: 2 gün, 'Lean Automation - Shipping Fast', aynı ücretsiz yurt içi servis", () => {
    const fast = buildFulfillmentPolicy(us, "UPSGround", "fast");
    const std = buildFulfillmentPolicy(us, "UPSGround", "standard");
    expect(fast.name).toBe(POLICY_NAMES.fulfillmentFast);
    expect(fast.name).toBe("Lean Automation - Shipping Fast");
    expect(fast.handlingTime).toEqual({ value: 2, unit: "DAY" });
    expect(fast.shippingOptions).toEqual(std.shippingOptions);
    expect(fast.shippingOptions[0].shippingServices[0].freeShipping).toBe(true);
  });

  it("iki politikanın adı farklı (find-by-name çakışmaz)", () => {
    expect(POLICY_NAMES.fulfillment).not.toBe(POLICY_NAMES.fulfillmentFast);
  });
});

describe("pickFulfillmentPolicyId", () => {
  const both = { fulfillmentPolicyId: "std", fulfillmentPolicyIdFast: "fast" };

  it("Prime + hızlı politika var → hızlı", () => {
    expect(pickFulfillmentPolicyId({ isPrime: true }, both)).toBe("fast");
  });

  it("Prime değil / bilinmiyor → standart", () => {
    expect(pickFulfillmentPolicyId({ isPrime: false }, both)).toBe("std");
    expect(pickFulfillmentPolicyId({ isPrime: null }, both)).toBe("std");
    expect(pickFulfillmentPolicyId({}, both)).toBe("std");
  });

  it("Prime ama hızlı politika yok → standart", () => {
    expect(pickFulfillmentPolicyId({ isPrime: true }, { fulfillmentPolicyId: "std", fulfillmentPolicyIdFast: null })).toBe("std");
    expect(pickFulfillmentPolicyId({ isPrime: true }, { fulfillmentPolicyId: "std" })).toBe("std");
  });
});

describe("needsFastPolicyBackfill", () => {
  const now = new Date("2026-12-12T12:00:00Z");

  it("hızlı politika varsa gerekmez", () => {
    expect(needsFastPolicyBackfill({ fulfillmentPolicyIdFast: "f", policiesCheckedAt: null }, now)).toBe(false);
  });

  it("yoksa ve hiç kontrol edilmediyse veya 1 günden eskiyse gerekir", () => {
    expect(needsFastPolicyBackfill({ fulfillmentPolicyIdFast: null, policiesCheckedAt: null }, now)).toBe(true);
    expect(
      needsFastPolicyBackfill({ fulfillmentPolicyIdFast: null, policiesCheckedAt: new Date("2026-12-10T00:00:00Z") }, now)
    ).toBe(true);
  });

  it("yoksa ama az önce denendiyse tekrar denenmez (her yayında API'ye gitme)", () => {
    expect(
      needsFastPolicyBackfill({ fulfillmentPolicyIdFast: null, policiesCheckedAt: new Date("2026-12-12T08:00:00Z") }, now)
    ).toBe(false);
  });
});
