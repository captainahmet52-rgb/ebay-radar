// Rotasyon: ölü ilanları (tedaviye cevap vermeyen) kapatıp yeniye yer açar.
// Güvenlik: aktif ilan sayısı tabanın (limitin yettiği ilan sayısının %50'si / 100) altına ASLA inmez; izleyicisi olan
// ilan kapatılmaz; Kalkan "paused" ise rotasyon yapılmaz (mağazayı küçültüp dolduramayız).

import { prisma } from "@/lib/prisma";
import { endListing } from "@/lib/ebay/inventory";
import { limitInListings } from "@/lib/ebay/upload-plan";
import { fetchWatchCount } from "@/lib/listing-health/title-revise";
import {
  describeRotationResult,
  planRotationCount,
  sortOldestFirst,
  type RotationCandidate,
} from "@/lib/listing-health/rotation";

/** Aday başına izleyici sorgusu (eBay GetItem) üst sınırı = hedef × bu çarpan. */
const WATCH_CHECK_MULTIPLIER = 3;

export interface RotationAccount {
  id: string;
  marketplace: string;
  rotationPerDay: number;
  sellingLimitQty: number | null;
  sellingLimitAmount: number | null;
  shieldMode: string;
}

/** Aktif ilan sayısı + eBay limitinin kaç ilana yettiği (adet ve tutar limitinden küçük olanı; bilinmiyorsa null). */
export async function loadRotationCapacity(
  account: Pick<RotationAccount, "id" | "sellingLimitQty" | "sellingLimitAmount">
): Promise<{ activeCount: number; limitListings: number | null }> {
  const agg = await prisma.listing.aggregate({
    where: { ebayAccountId: account.id, status: "active" },
    _count: { _all: true },
    _avg: { currentPrice: true },
  });
  const activeCount = agg._count._all;
  const { qty } = limitInListings({
    limitQty: account.sellingLimitQty,
    limitAmount: account.sellingLimitAmount,
    activeListings: activeCount,
    avgEbayPrice: agg._avg.currentPrice,
  });
  return { activeCount, limitListings: qty };
}

export interface RotationOutcome {
  ended: number;
  skippedWatchers: number;
  failed: number;
  message: string;
}

export async function runRotation(
  account: RotationAccount,
  candidates: readonly RotationCandidate[],
  now: Date = new Date()
): Promise<RotationOutcome> {
  const none = (message: string): RotationOutcome => ({ ended: 0, skippedWatchers: 0, failed: 0, message });
  if (account.rotationPerDay <= 0) return none("Rotasyon kapalı.");
  if (account.shieldMode === "paused") return none("Hesap Kalkanı yüklemeyi durdurduğu için rotasyon yapılmadı.");
  if (candidates.length === 0) return none("Kapatılacak ölü ilan yok.");

  const { activeCount, limitListings } = await loadRotationCapacity(account);
  const target = planRotationCount({
    rotationPerDay: account.rotationPerDay,
    activeCount,
    limitListings,
    candidateCount: candidates.length,
  });
  if (target === 0) return none("İlan sayısı alt sınıra yakın olduğu için rotasyon yapılmadı.");

  let ended = 0;
  let skippedWatchers = 0;
  let failed = 0;
  let checks = 0;
  const maxChecks = target * WATCH_CHECK_MULTIPLIER;

  for (const cand of sortOldestFirst(candidates)) {
    if (ended >= target || checks >= maxChecks) break;
    // Taze durum: aday listesi oluştuğundan beri satılmış/kapanmış olabilir
    const l = await prisma.listing.findUnique({
      where: { id: cand.id },
      select: {
        id: true, userId: true, productId: true, ebayAccountId: true, ebayListingId: true, ebaySku: true,
        ebayOfferId: true, status: true, sales30d: true, impressions30d: true, createdAt: true,
        product: { select: { asin: true } },
      },
    });
    if (!l || l.status !== "active" || l.ebayAccountId !== account.id || (l.sales30d ?? 0) > 0) continue;
    if (!l.ebayListingId) continue;

    checks++;
    const watchers = await fetchWatchCount(account.id, account.marketplace, l.ebayListingId);
    if (watchers !== null) {
      await prisma.listing.update({ where: { id: l.id }, data: { watchCount: watchers } });
      if (watchers > 0) {
        skippedWatchers++;
        continue;
      }
    }

    try {
      const sku = l.ebaySku ?? (l.product?.asin ? `EBAY-${l.product.asin}` : null);
      await endListing(account.id, sku, l.ebayOfferId ?? null);
    } catch (err) {
      failed++;
      console.error("[rotation] ilan sonlandırılamadı:", err instanceof Error ? err.message : err);
      continue;
    }

    // eBay'de kapandı → DB. "ended" ASIN'i depo havuzuna geri bırakır (ebay-auto-upload münhasırlık kuralı).
    await prisma.listing.update({
      where: { id: l.id },
      data: { status: "ended", currentQty: 0, endedReason: "rotation", endedAt: now },
    });
    await prisma.listingEvent.create({
      data: {
        userId: l.userId,
        ebayAccountId: account.id,
        listingId: l.id,
        productId: l.productId,
        type: "rotated",
        oldValue: l.impressions30d,
        detail: `Rotasyon: ${Math.floor((now.getTime() - l.createdAt.getTime()) / 86_400_000)} günlük ilan, 30 günde satış yok (${l.product?.asin ?? "?"})`,
      },
    });
    ended++;
  }

  const extra = skippedWatchers > 0 ? ` ${skippedWatchers} ilan izleyicisi olduğu için bırakıldı.` : "";
  const fail = failed > 0 ? ` ${failed} ilan eBay'de kapatılamadı.` : "";
  return {
    ended,
    skippedWatchers,
    failed,
    message: `${describeRotationResult({ ended, wanted: target })}${extra}${fail}`,
  };
}
