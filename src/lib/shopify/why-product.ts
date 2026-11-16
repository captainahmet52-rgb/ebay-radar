// "Neden bu ürün?" kartı — depodaki ürünün seçilme gerekçesi (saf, test edilebilir):
//   1) Talep kanıtı: Radar'ın ürünü bulduğu reklam/trend sinyalleri (hangi kaynak,
//      ne kadar güçlü, reklam metninden kısa alıntı)
//   2) Tedarik güveni: AliExpress satış adedi + puanı
//   3) Kâr dökümü: satış fiyatı − ürün/kargo − ödeme komisyonu − reklam = net kâr
import { z } from "zod";
import { SHOPIFY_PRICING, type ShopifyPriceResult, type ShopifyPricingConfig } from "@/lib/shopify/pricing";

export const MAX_EVIDENCE = 5;

export const DemandEvidenceSchema = z.object({
  source: z.string().min(1).max(80), // ör. "Meta reklamı (ABD)", "TikTok reklamı (US)"
  strength: z.string().min(1).max(120), // ör. "45 gündür yayında, 3 varyasyon"
  text: z.string().max(200).nullable().optional(), // reklam metninden kısa alıntı
});

export type DemandEvidence = z.infer<typeof DemandEvidenceSchema>;

/** DB'deki JSON'u güvenle okur — bozuk kayıtlar atlanır, en fazla MAX_EVIDENCE. */
export function parseDemandEvidence(value: unknown): DemandEvidence[] {
  if (!Array.isArray(value)) return [];
  const out: DemandEvidence[] = [];
  for (const item of value) {
    const parsed = DemandEvidenceSchema.safeParse(item);
    if (parsed.success) out.push(parsed.data);
    if (out.length >= MAX_EVIDENCE) break;
  }
  return out;
}

export interface ProfitBreakdown {
  salePriceUsd: number;
  productAndShippingUsd: number;
  paymentFeeUsd: number;
  adCostUsd: number;
  adCostIsEstimate: boolean;
  netProfitUsd: number;
  netMarginPct: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Fiyat hesabını satıcının okuyacağı kalemlere ayırır (toplamı net kâra eşit). */
export function buildProfitBreakdown(
  pricing: ShopifyPriceResult,
  config: ShopifyPricingConfig = SHOPIFY_PRICING
): ProfitBreakdown {
  const paymentFee = round2(pricing.salePrice * config.paymentFeeRate + config.paymentFixedFeeUsd);
  return {
    salePriceUsd: pricing.salePrice,
    productAndShippingUsd: pricing.totalCostUsd,
    paymentFeeUsd: paymentFee,
    adCostUsd: pricing.adCostUsd,
    adCostIsEstimate: pricing.adCostSource === "estimate",
    netProfitUsd: pricing.estimatedProfitUsd,
    netMarginPct: pricing.salePrice > 0 ? Math.round((pricing.estimatedProfitUsd / pricing.salePrice) * 100) : 0,
  };
}

/** Tedarik güveni satırı: AliExpress'te kaç kişi aldı, kaç puan. */
export function supplyTrustLine(aliOrders: number, aliRating: number): string {
  return `AliExpress'te ${aliOrders.toLocaleString("tr-TR")} satış, ${aliRating.toFixed(1)}/5 puan`;
}
