import { describe, expect, it } from "vitest";
import { adFeeRate, withAdFee } from "@/lib/cross-market";
import { calculateEbayPrice } from "@/lib/repricer";
import { examplePriceLineTr } from "@/lib/auto-upload-view";
import { EBAY_MARKETPLACES } from "@/lib/ebay-markets";

const running = { adsEnabled: true, adRatePct: 5, adCampaignId: "c1" };
const base = { extraRate: 0.0155, extraSourceFixed: 0 };
const priceFor = (extraRate: number) => calculateEbayPrice(30, 0.136, 0.2, EBAY_MARKETPLACES.EBAY_US, extraRate).ebayPrice;

describe("adFeeRate", () => {
  it("çalışan reklamda oranı kesire çevirir", () => expect(adFeeRate(running)).toBe(0.05));
  it.each([
    ["kapalı", { ...running, adsEnabled: false }],
    ["kampanyası kurulmamış", { ...running, adCampaignId: null }],
    ["oranı bozuk", { ...running, adRatePct: NaN }],
    ["mağaza yok", null],
  ])("%s mağazada 0", (_ad, ad) => expect(adFeeRate(ad)).toBe(0));
});

describe("reklam payı fiyata girer", () => {
  it("girdi nesnesini değiştirmez", () => {
    expect(withAdFee(base, running).extraRate).toBeCloseTo(0.0655);
    expect(base.extraRate).toBe(0.0155);
  });

  it("30 $ maliyet: 46,88 $ yerine 50,79 $; reklam düşünce %20 marj kalır", () => {
    expect(priceFor(base.extraRate)).toBe(46.88);
    const price = priceFor(withAdFee(base, running).extraRate);
    expect(price).toBe(50.79);
    const profit = price * (1 - 0.136 - 0.0155 - 0.05) - 30 - 0.4;
    expect(profit / price).toBeCloseTo(0.2, 3);
  });

  it("örnek satır reklam payını yalnız varsa söyler", () => {
    const input = { ebaySite: "EBAY_US", sourceMarket: "US", marginPct: 20, amazonPrice: 30 };
    expect(examplePriceLineTr(input)).toBe("30 $ ürün → 46,88 $ listelenir (eBay kesintisi dahil)");
    expect(examplePriceLineTr({ ...input, adRatePct: 5 })).toBe("30 $ ürün → 50,79 $ listelenir (eBay kesintisi ve %5 reklam payı dahil)");
  });
});
