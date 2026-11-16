// Otomatik ürün akışı kuralları (saf fonksiyonlar + ayar doğrulama).
// Worker: worker/jobs/shopify-auto-upload.ts — ayar: PATCH /api/shopify/accounts/[id].
import { z } from "zod";
import type { Prisma } from "@prisma/client";

/** Satıcının değiştirebildiği ayarların sınırları (UI ve API aynı yerden okur). */
export const AUTO_UPLOAD_BOUNDS = {
  dailyLimit: { min: 1, max: 50 },
  minOrders: { min: 0, max: 100_000 },
  minRating: { min: 0, max: 5 },
  maxCostUsd: { min: 1, max: 500 },
} as const;

const b = AUTO_UPLOAD_BOUNDS;
export const autoUploadSettingsSchema = z.object({
  autoUploadEnabled: z.boolean().optional(),
  autoUploadDailyLimit: z.number().int().min(b.dailyLimit.min).max(b.dailyLimit.max).optional(),
  autoUploadMinOrders: z.number().int().min(b.minOrders.min).max(b.minOrders.max).optional(),
  autoUploadMinRating: z.number().min(b.minRating.min).max(b.minRating.max).optional(),
  autoUploadMaxCostUsd: z.number().min(b.maxCostUsd.min).max(b.maxCostUsd.max).optional(),
});

export interface AutoUploadRules {
  autoUploadMinOrders: number;
  autoUploadMinRating: number;
  autoUploadMaxCostUsd: number;
}

// Deneme sürümündeki mağazada günlük üst sınır: her yeni ürün ücretli AI görsel/metin
// üretir — deneme hesapları bu maliyeti sınırsız tetiklemesin.
export const TRIAL_DAILY_CAP = 3;

/** Satıcının günlük ayarı, deneme mağazasında TRIAL_DAILY_CAP ile sınırlanır. */
export function effectiveDailyLimit(dailyLimit: number, accessState: "trial" | "active" | "frozen"): number {
  if (accessState === "frozen") return 0;
  return accessState === "trial" ? Math.min(dailyLimit, TRIAL_DAILY_CAP) : dailyLimit;
}

/** Bu turda en fazla kaç ürün yüklenebilir: günlük adet ve paket limiti asla aşılmaz. */
export function remainingAutoUploads(p: {
  dailyLimit: number;
  uploadedToday: number;
  productLimit: number;
  activeListings: number;
}): number {
  return Math.max(0, Math.min(p.dailyLimit - p.uploadedToday, p.productLimit - p.activeListings));
}

/** Günlük sayaç UTC gününe göre (sunucu saat diliminden bağımsız). */
export function startOfUtcDay(now: Date = new Date()): Date {
  const d = new Date(now);
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

/** Maliyet tavanı ürün + kargo toplamına uygulanır (DB tek alanı filtreler, toplam burada). */
export function isWithinCost(product: { aliCostUsd: number; aliShippingUsd: number }, maxCostUsd: number): boolean {
  return product.aliCostUsd + product.aliShippingUsd <= maxCostUsd;
}

/** Mağazaya henüz yüklenmemiş, satılabilir ve kurallara uyan depo ürünleri. */
export function candidateWhere(accountId: string, rules: AutoUploadRules): Prisma.AmazonDepotProductWhereInput {
  return {
    status: "active",
    brandSafe: true,
    // determineAmazonQty ile aynı kural: "low" yalnız en az 3 adetse satılabilir
    // (yoksa her tur aynı ürünü çekip eleyip listeyi tıkardı)
    OR: [{ aliStockStatus: "in_stock" }, { aliStockStatus: "low", aliStockQty: { gte: 3 } }],
    aliOrders: { gte: rules.autoUploadMinOrders },
    aliRating: { gte: rules.autoUploadMinRating },
    aliCostUsd: { lte: rules.autoUploadMaxCostUsd },
    shopifyListings: { none: { shopifyAccountId: accountId } },
  };
}

/**
 * Sıralama: önce Radar'ın ABD viral reklam sinyalinden gelen ürünler
 * (sourceChannel "shopify" > "amazon" alfabetik), sonra Radar puanı, sonra talep.
 */
export const CANDIDATE_ORDER: Prisma.AmazonDepotProductOrderByWithRelationInput[] = [
  { sourceChannel: "desc" },
  { radarScore: { sort: "desc", nulls: "last" } },
  { aliOrders: "desc" },
  { createdAt: "desc" },
];
