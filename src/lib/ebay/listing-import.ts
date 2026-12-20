// Mevcut eBay ilanlarını içe aktarma orkestratörü.
//
// İKİ FAZLI (maliyet kontrolü için kritik):
//   1) KEŞİF (runDiscovery): Trading API ile satıcının TÜM aktif ilanlarını çek.
//      Sadece eBay çağrısı — scraper maliyeti YOK. SKU'dan ASIN ayıkla:
//        ASIN yok  → matchStatus "searching" (başlıkla Amazon'da aranır: VDS eklentisi,
//                    ScanRequest kind "keyword"; sonuç import-asin-search job'ında
//                    eşleştirilir → ASIN bulunursa "pending")
//        ASIN var  → matchStatus "pending"   (doğrulama bekliyor)
//   2) DOĞRULAMA (verifyMatch): SADECE ASIN'li ilanlar için Amazon verisini (VDS eklentisi)
//      al ve SIFIR HATA motoruyla (decideMatch) karar ver. Sayıca sınırlı (ASIN'li alt küme) ve kademeli yapılır.
//
// OTOMATİK TAKİP: Sıfır-hata doğrulamadan "confirmed" çıkan ilan (SKU yolu da, başlık
// araması yolu da) OTOMATİK takibe alınır (enableTracking). "review" (şüpheli) ilanlar
// ASLA otomatik alınmaz; satıcı panelden "Onayla ve takibe al" (approveAndTrack) der.
// Satıcı istediği an takibi kapatabilir.

import { prisma } from "@/lib/prisma";
import { getValidToken } from "@/lib/ebay/oauth";
import { fetchActiveListingsPage } from "@/lib/ebay/trading";
import { extractAsinFromSku, decideMatch } from "@/lib/ebay/asin-matcher";
import { buildSearchQuery, REASON_SEARCHING, REASON_TITLE_TOO_SHORT } from "@/lib/ebay/asin-search";
import { enqueueRequests, cleanValue } from "@/lib/scanner/requests";
import { readLiveAmazonProduct } from "@/lib/scanner/live-product";
import { pollProductQueue, verifyImportMatchQueue } from "@/lib/queues";
import { hasStoreAccess } from "@/lib/store-access";
import { chunk, runBatched, DB_CONCURRENCY, QUEUE_CHUNK } from "@/lib/batch";
import type { ParsedEbayListing } from "@/lib/ebay/trading-parser";

/** Eşleşme doğrulamasında eklenti okuması en fazla bu kadar eski olabilir. */
const VERIFY_FRESH_MS = 24 * 3600_000;

// eBay marketplace → Amazon kaynak pazarı (en iyi tahmin; satıcı sonra değiştirebilir)
const MARKETPLACE_TO_AMAZON: Record<string, string> = {
  EBAY_US: "US",
  EBAY_GB: "UK",
  EBAY_DE: "DE",
  EBAY_CA: "CA",
};

function amazonMarketFor(marketplace: string): string {
  return MARKETPLACE_TO_AMAZON[marketplace] ?? "US";
}

export interface DiscoveredClassification {
  detectedAsin: string | null;
  // pending → ASIN var, Amazon doğrulaması bekliyor
  // unmatched → SKU'da ASIN yok (SADECE SKU bakışı; başlık araması için planDiscovered'a bak)
  matchStatus: "pending" | "unmatched";
  matchReason: string;
}

/**
 * Keşif anındaki sınıflandırma (SAF — ağ yok). SKU'da ASIN var mı?
 * Bu noktada Amazon'a HENÜZ bakılmaz; sadece doğrulanmaya değer mi belirlenir.
 */
export function classifyDiscovered(listing: ParsedEbayListing): DiscoveredClassification {
  const asin = extractAsinFromSku(listing.ebaySku);
  if (!asin) {
    return {
      detectedAsin: null,
      matchStatus: "unmatched",
      matchReason: "SKU'da ASIN yok — otomatik eşleşme yapılamaz",
    };
  }
  return {
    detectedAsin: asin,
    matchStatus: "pending",
    matchReason: "ASIN bulundu — Amazon doğrulaması bekliyor",
  };
}

export interface DiscoveredPlan {
  detectedAsin: string | null;
  // searching → SKU'da ASIN yok ama başlık aranabilir; searchQuery dolu
  matchStatus: "pending" | "searching" | "unmatched";
  matchReason: string;
  searchQuery: string | null;
}

/**
 * Keşif planı (SAF): SKU'da ASIN → "pending"; yoksa başlıktan arama sorgusu üretilebiliyorsa
 * "searching" (+ searchQuery); başlık aramaya yetmiyorsa "unmatched".
 * searchQuery, ScanRequest.value ile BİREBİR aynı olsun diye cleanValue'dan geçirilir.
 */
export function planDiscovered(listing: ParsedEbayListing): DiscoveredPlan {
  const cls = classifyDiscovered(listing);
  if (cls.detectedAsin) return { ...cls, searchQuery: null };

  const query = buildSearchQuery(listing.title);
  const clean = query ? cleanValue("keyword", query) : null;
  if (!clean) {
    return { ...cls, matchReason: REASON_TITLE_TOO_SHORT, searchQuery: null };
  }
  return { detectedAsin: null, matchStatus: "searching", matchReason: REASON_SEARCHING, searchQuery: clean };
}

/**
 * Arama sorgularını Amazon pazarına göre gruplayıp ScanRequest kuyruğuna alır (kind
 * "keyword", source "import"). Aynı sorgu birçok ilanda ortak olabilir: benzersizlik
 * (kind, market, value) ve enqueueRequests dedupe'u bunu çözer. 200'lük parçalama
 * enqueueRequests içinde yapılır → girdi büyük olsa da sorgu sayısı sınırlı kalır.
 */
export async function enqueueSearchQueries(items: ReadonlyArray<{ market: string; query: string }>): Promise<void> {
  const byMarket = new Map<string, Set<string>>();
  for (const it of items) {
    const set = byMarket.get(it.market) ?? new Set<string>();
    set.add(it.query);
    byMarket.set(it.market, set);
  }
  for (const [market, queries] of byMarket) {
    await enqueueRequests("keyword", market, [...queries], "import");
  }
}

// ─── 1) KEŞİF ───────────────────────────────────────────────────────────────────

const PAGE_SIZE = 200;

/**
 * Bir ListingImport için satıcının tüm aktif ilanlarını çeker ve ImportedListing
 * satırları olarak kaydeder. Scraper kullanmaz. Sayfa imleci (pageCursor) ile
 * yarıda kalırsa devam edebilir. Tamamlanınca status "completed" (veya "failed").
 */
export async function runDiscovery(importId: string): Promise<void> {
  const imp = await prisma.listingImport.findUnique({ where: { id: importId } });
  if (!imp) throw new Error(`ListingImport bulunamadı: ${importId}`);

  const account = await prisma.ebayAccount.findUnique({ where: { id: imp.ebayAccountId } });
  if (!account) throw new Error(`EbayAccount bulunamadı: ${imp.ebayAccountId}`);

  const amazonMarket = amazonMarketFor(account.marketplace);
  const ebaySite = account.marketplace;

  await prisma.listingImport.update({
    where: { id: importId },
    data: { status: "fetching", startedAt: imp.startedAt ?? new Date(), error: null },
  });

  let accessToken: string;
  try {
    accessToken = await getValidToken(imp.ebayAccountId);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await prisma.listingImport.update({
      where: { id: importId },
      data: { status: "failed", error: `Token alınamadı: ${msg}`, finishedAt: new Date() },
    });
    throw err;
  }

  let page = imp.pageCursor ?? 1;
  let totalPages = imp.totalPages ?? 1;
  let processed = imp.processedListings;

  try {
    do {
      // Uzun import (binlerce ilan, yüzlerce sayfa) token ömrünü (2sa) aşabilir →
      // her 20 sayfada bir token'ı tazele (getValidToken gerekiyorsa yeniler).
      if (page > 1 && page % 20 === 0) {
        accessToken = await getValidToken(imp.ebayAccountId);
      }

      const result = await fetchActiveListingsPage({
        accessToken,
        marketplace: account.marketplace,
        pageNumber: page,
        entriesPerPage: PAGE_SIZE,
      });

      if (result.ack === "Failure") {
        const detail = result.errors.join("; ") || "bilinmeyen Trading API hatası";
        throw new Error(detail);
      }

      totalPages = result.totalPages ?? totalPages;

      // Sayfa içi upsert'ler SINIRLI eş zamanlı (sıralı 200 round-trip yerine) —
      // her ilan farklı ebayItemId (çakışmaz). 100K ilanda süreyi ~onlarca kat kısaltır;
      // resume güvenliği korunur (imleç yalnız TÜM sayfa yazıldıktan sonra ilerler).
      const upserted = await runBatched(result.listings, DB_CONCURRENCY, (listing) => {
        const cls = planDiscovered(listing);
        return prisma.importedListing.upsert({
          where: {
            ebayAccountId_ebayItemId: {
              ebayAccountId: imp.ebayAccountId,
              ebayItemId: listing.ebayItemId,
            },
          },
          create: {
            userId: imp.userId,
            ebayAccountId: imp.ebayAccountId,
            ebayItemId: listing.ebayItemId,
            ebaySku: listing.ebaySku,
            title: listing.title,
            price: listing.price,
            currency: listing.currency,
            quantity: listing.quantityAvailable,
            imageUrl: listing.imageUrl,
            ebaySite,
            detectedAsin: cls.detectedAsin,
            amazonMarket,
            matchStatus: cls.matchStatus,
            matchReason: cls.matchReason,
            searchQuery: cls.searchQuery,
            searchedAt: cls.matchStatus === "searching" ? new Date() : null,
          },
          update: {
            // Re-import: eBay tarafı tazelensin; eşleşme durumu pending/unmatched'e RESET
            // edilmez eğer zaten doğrulanmışsa (confirmed/review korunur).
            ebaySku: listing.ebaySku,
            title: listing.title,
            price: listing.price,
            currency: listing.currency,
            quantity: listing.quantityAvailable,
            imageUrl: listing.imageUrl,
          },
        });
      });
      processed += result.listings.length;

      // Başlıkla aranacak ("searching") ilanların sorgularını TEK toplu çağrıyla kuyruğa al
      // (ilan başına ayrı sorgu yok). Re-import'ta zaten çözülmüş ilanlar "searching" değildir
      // → yeniden aranmaz. Kuyruk hatası keşfi düşürmesin: ilan "searching" kalır, job'un
      // eski-ilan toparlaması (requeue) sorguyu sonra yeniden kuyruğa alır.
      try {
        await enqueueSearchQueries(
          upserted
            .filter((r) => r.matchStatus === "searching" && r.searchQuery)
            .map((r) => ({ market: r.amazonMarket, query: r.searchQuery as string }))
        );
      } catch (err) {
        console.error(`[listing-import] arama sorguları kuyruğa alınamadı (${importId}, sayfa ${page}):`, err);
      }

      // İlerleme + imleç kaydet (yarıda kesilirse buradan devam)
      page += 1;
      await prisma.listingImport.update({
        where: { id: importId },
        data: { processedListings: processed, pageCursor: page, totalPages },
      });
    } while (page <= totalPages);

    // Sayaçları tazele (unmatched / pending dağılımı)
    const [unmatched, pending] = await Promise.all([
      prisma.importedListing.count({ where: { ebayAccountId: imp.ebayAccountId, matchStatus: "unmatched" } }),
      prisma.importedListing.count({ where: { ebayAccountId: imp.ebayAccountId, matchStatus: "pending" } }),
    ]);

    await prisma.listingImport.update({
      where: { id: importId },
      data: {
        status: "completed",
        totalListings: processed,
        unmatchedCount: unmatched,
        finishedAt: new Date(),
        pageCursor: null,
      },
    });

    // Keşif bitti → ASIN'li ("pending") ilanları OTOMATİK doğrulamaya al. Doğrulamada
    // "confirmed" çıkanlar verifyMatch içinde OTOMATİK stok takibine girer. Maliyet plan
    // kotasıyla (productLimit) sınırlı. Hata olsa bile keşif "completed" kalır (yalnız logla).
    try {
      await enqueueVerificationForAccount(imp.ebayAccountId);
    } catch (err) {
      console.error(`[listing-import] otomatik doğrulama kuyruğa alınamadı (${importId}):`, err);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await prisma.listingImport.update({
      where: { id: importId },
      data: { status: "failed", error: msg.slice(0, 500), processedListings: processed, pageCursor: page },
    });
    throw err;
  }
}

// ─── 2) DOĞRULAMA ────────────────────────────────────────────────────────────────

/**
 * Tek bir ImportedListing'i Amazon verisiyle doğrular (eklenti okuması).
 * SADECE detectedAsin olanlar için anlamlı. decideMatch ile confirmed/review kararı.
 * Bu fonksiyon HİÇBİR şeyi otomatik fiyatlamaz/yayınlamaz — yalnız eşleşmeyi işaretler.
 */
export async function verifyMatch(importedListingId: string): Promise<void> {
  const il = await prisma.importedListing.findUnique({ where: { id: importedListingId } });
  if (!il) throw new Error(`ImportedListing bulunamadı: ${importedListingId}`);

  if (!il.detectedAsin) {
    // ASIN yok → doğrulanacak bir şey yok, unmatched'te kalır.
    return;
  }

  // Amazon verisi: VDS ürün eklentisinin son 24 saatteki okuması. Henüz yoksa AmazonDataPendingError
  // fırlar (worker erteler, "review"a düşürmeyiz); okunamayan/yanlış sayfa verisi hiç dönmez.
  // Ürün gerçekten yoksa 404 → stok "out", price/title boş → decideMatch doğal olarak "review" verir
  // (asla körlemesine confirm yok).
  const scraped = await readLiveAmazonProduct(il.detectedAsin, il.amazonMarket, {
    since: new Date(Date.now() - VERIFY_FRESH_MS),
    source: "import",
  });
  const amazon = { asin: il.detectedAsin, title: scraped.title, price: scraped.price };

  // detectedAsin: SKU'da ASIN yoksa başlık aramasından gelen aday (SKU'daki ASIN öncelikli).
  const decision = decideMatch(
    { sku: il.ebaySku, ebayTitle: il.title ?? "", ebayPrice: il.price, detectedAsin: il.detectedAsin },
    amazon
  );

  await prisma.importedListing.update({
    where: { id: importedListingId },
    data: {
      matchStatus: decision.status, // confirmed | review | unmatched
      matchConfidence: decision.confidence,
      matchReason: decision.reason,
    },
  });

  // SIFIR HATA confirm → OTOMATİK stok/fiyat takibine al (Product + legacy Listing + ilk poll).
  // ASIN SKU'dan da, başlık aramasından da gelmiş olabilir — iki yol aynı kapıdan geçer.
  // "review" (şüpheli) ve "unmatched" ASLA otomatik takibe alınmaz: yanlış ürünü takip
  // etmek gerçek eBay ilanını bozar (oversell/yanlış fiyat). Bunlar panelde bekler;
  // "review" için satıcı "Onayla ve takibe al" (approveAndTrack) der.
  if (decision.status === "confirmed") {
    try {
      await enableTracking(importedListingId);
    } catch (err) {
      console.error(`[listing-import] otomatik takip açılamadı (${importedListingId}):`, err);
    }
  }

  // Import sayaçlarını tazele (en güncel dağılım panelde görünsün)
  await refreshImportCounters(il.ebayAccountId);
}

// ─── 3) OTOMATİK ZİNCİR YARDIMCILARI ─────────────────────────────────────────────

/**
 * Keşif bittikten sonra "pending" (ASIN'li) ilanları doğrulama kuyruğuna alır.
 * Scraper maliyeti plan productLimit ile SINIRLI (zaten confirmed olanlar kotadan düşülür).
 * Otomatik akış (mağaza bağlanınca) ve manuel /verify aynı çekirdek mantığı paylaşır.
 * @returns kuyruğa eklenen ilan sayısı.
 */
export async function enqueueVerificationForAccount(
  ebayAccountId: string,
  opts?: { limit?: number }
): Promise<number> {
  const remainingQuota = await remainingVerifyQuota(ebayAccountId);
  const cap = Math.min(opts?.limit ?? remainingQuota, remainingQuota);
  if (cap <= 0) return 0;

  const pending = await prisma.importedListing.findMany({
    where: { ebayAccountId, matchStatus: "pending" },
    select: { id: true },
    orderBy: { createdAt: "asc" },
    take: cap,
  });

  // Sınırsız Promise.all(.add) yerine parçalı addBulk — cap (plan kotası) büyük
  // olsa da Redis'e tek tur/parça. jobId stable → idempotent (tekrar tetiklenirse
  // aynı ilan iki kez doğrulanmaz).
  const jobs = pending.map((p) => ({
    name: "verify-import-match" as const,
    data: { importedListingId: p.id },
    opts: { jobId: `verify-import-match-${p.id}` },
  }));
  for (const part of chunk(jobs, QUEUE_CHUNK)) {
    await verifyImportMatchQueue.addBulk(part);
  }
  return pending.length;
}

/**
 * Mağazanın doğrulama/takip için kalan kotası (scraper maliyet tavanı). Mağaza yoksa veya
 * dondurulmuşsa (deneme yok + paket yok) 0 → SCRAPER masrafı yapılmaz. PAKET = MAĞAZA:
 * kota bu mağazanın paketine özeldir; zaten "confirmed" olanlar düşülür.
 */
export async function remainingVerifyQuota(ebayAccountId: string): Promise<number> {
  const account = await prisma.ebayAccount.findUnique({
    where: { id: ebayAccountId },
    select: { trialEndsAt: true, paidUntil: true, productLimit: true },
  });
  if (!account) return 0;
  if (!hasStoreAccess({ trialEndsAt: account.trialEndsAt, paidUntil: account.paidUntil })) return 0;

  const confirmedCount = await prisma.importedListing.count({
    where: { ebayAccountId, matchStatus: "confirmed" },
  });
  return Math.max(0, account.productLimit - confirmedCount);
}

/**
 * Belirli ilanları (örn. başlık aramasında ASIN'i bulunanlar) doğrulama kuyruğuna alır.
 * Kota/dondurma kuralı enqueueVerificationForAccount ile aynı; kota yetmeyenler "pending"
 * kalır (panelde "Amazon'da Doğrula" ile sonra alınır). jobId'ye zaman damgası eklenir:
 * aynı ilan için eski, tamamlanmış bir job id'si yeni doğrulamayı sessizce yutmasın.
 * @returns kuyruğa eklenen ilan sayısı.
 */
export async function enqueueVerificationForIds(ebayAccountId: string, ids: readonly string[]): Promise<number> {
  if (ids.length === 0) return 0;
  const cap = await remainingVerifyQuota(ebayAccountId);
  if (cap <= 0) return 0;

  const picked = ids.slice(0, cap);
  const stamp = Date.now();
  const jobs = picked.map((id) => ({
    name: "verify-import-match" as const,
    data: { importedListingId: id },
    opts: { jobId: `verify-import-match-${id}-${stamp}` },
  }));
  for (const part of chunk(jobs, QUEUE_CHUNK)) {
    await verifyImportMatchQueue.addBulk(part);
  }
  return picked.length;
}

/** "review" ilanı satıcı onayıyla takibe alma sonucu. */
export type ApproveResult = { ok: true; productId: string } | { ok: false; status: number; error: string };

/**
 * Satıcı bir "review" (şüpheli) ilanı elle ONAYLAR ve takibe alır ("Onayla ve takibe al").
 * Sadece review + ASIN'li ilanlar; kota dolu/dondurulmuş mağazada reddedilir (otomatik yolla
 * aynı maliyet tavanı). Karar satıcıya aittir → matchReason'a kaydedilir, confidence değişmez.
 */
export async function approveAndTrack(importedListingId: string): Promise<ApproveResult> {
  const il = await prisma.importedListing.findUnique({ where: { id: importedListingId } });
  if (!il) return { ok: false, status: 404, error: "İlan bulunamadı" };
  if (il.matchStatus !== "review" || !il.detectedAsin) {
    return { ok: false, status: 409, error: "Sadece İNCELENECEK (review) ve ASIN'li ilanlar onaylanabilir" };
  }
  if ((await remainingVerifyQuota(il.ebayAccountId)) <= 0) {
    return { ok: false, status: 409, error: "Takip kotası dolu ya da mağaza dondurulmuş" };
  }

  // Koşullu güncelleme: arada başka işlem durumu değiştirdiyse ezme.
  const claimed = await prisma.importedListing.updateMany({
    where: { id: il.id, matchStatus: "review" },
    data: { matchStatus: "confirmed", matchReason: "Satıcı elle onayladı" },
  });
  if (claimed.count === 0) return { ok: false, status: 409, error: "İlan durumu değişti, sayfayı yenile" };

  const productId = await enableTracking(il.id);
  if (!productId) {
    // Geri al: takip açılamadıysa ilan "confirmed" görünüp takipsiz kalmasın.
    await prisma.importedListing.updateMany({
      where: { id: il.id, matchStatus: "confirmed", trackingEnabled: false },
      data: { matchStatus: "review", matchReason: il.matchReason },
    });
    return { ok: false, status: 409, error: "Takip açılamadı" };
  }
  await refreshImportCounters(il.ebayAccountId);
  return { ok: true, productId };
}

/**
 * Bir ImportedListing'i stok/fiyat takibine alır: ASIN deposunda Product upsert +
 * legacy Listing oluştur/aktif et + ilk poll'u tetikle. SADECE confirmed + ASIN'li.
 * Idempotent (zaten takipteyse mevcut productId döner). Hem otomatik akış (verifyMatch)
 * hem manuel route bu fonksiyonu kullanır → mantık tek yerde.
 * @returns oluşturulan/bulunan productId; koşul sağlanmazsa null.
 */
export async function enableTracking(importedListingId: string): Promise<string | null> {
  const il = await prisma.importedListing.findUnique({ where: { id: importedListingId } });
  if (!il) return null;
  if (il.matchStatus !== "confirmed" || !il.detectedAsin) return null;
  if (il.trackingEnabled && il.linkedProductId) return il.linkedProductId; // zaten takipte

  const asin = il.detectedAsin;
  const productId = await prisma.$transaction(async (tx) => {
    const product = await tx.product.upsert({
      where: { asin },
      create: {
        asin,
        title: il.title,
        imageUrl: il.imageUrl,
        amazonMarket: il.amazonMarket,
        status: "active",
        // MALİYET KONTROLÜ (Plan A): içe aktarılan ürün YAVAŞ tarama ("dead", 12 saat) ile
        // başlar → 300 ürün gün-1'den limite dolsa bile scraper maliyeti düşük kalır.
        // SATINCA retier-products otomatik "hot"a çıkarır (lastSoldAt, yaş kısıtı yok);
        // AZ-STOKTA poll-product "hot" tutar. Manuel eklenen ürünler default "normal" kalır.
        pollTier: "dead",
      },
      // update'te pollTier'a DOKUNMA: ürün zaten varsa (başka listing satıyor olabilir)
      // mevcut kademesini ezme.
      update: { status: "active" },
    });

    const existing = await tx.listing.findFirst({
      where: { ebayAccountId: il.ebayAccountId, ebayListingId: il.ebayItemId },
      select: { id: true },
    });

    let listingId: string;
    if (existing) {
      await tx.listing.update({
        where: { id: existing.id },
        data: {
          status: "active",
          isLegacy: true,
          ebaySku: il.ebaySku,
          currentPrice: il.price,
          currentQty: il.quantity ?? 1,
        },
      });
      listingId = existing.id;
    } else {
      const created = await tx.listing.create({
        data: {
          userId: il.userId,
          productId: product.id,
          ebayAccountId: il.ebayAccountId,
          ebayListingId: il.ebayItemId, // legacy ItemID
          ebaySku: il.ebaySku,
          isLegacy: true,
          ebaySite: il.ebaySite,
          currentPrice: il.price,
          currentQty: il.quantity ?? 1,
          publishStage: "published",
          status: "active",
        },
        select: { id: true },
      });
      listingId = created.id;
    }

    await tx.importedListing.update({
      where: { id: il.id },
      data: {
        trackingEnabled: true,
        linkedProductId: product.id,
        linkedListingId: listingId,
      },
    });

    return product.id;
  });

  // İlk taramayı hemen tetikle (Amazon'dan taze fiyat/stok → eBay'e yansıt)
  await pollProductQueue.add(
    "poll-product",
    { productId },
    { jobId: `poll-product-${productId}` }
  );

  return productId;
}

/** Mağazanın en güncel eşleşme dağılımını (confirmed/review/unmatched) son import'a yazar. */
async function refreshImportCounters(ebayAccountId: string): Promise<void> {
  const latest = await prisma.listingImport.findFirst({
    where: { ebayAccountId },
    orderBy: { createdAt: "desc" },
  });
  if (!latest) return;

  const [confirmed, review, unmatched] = await Promise.all([
    prisma.importedListing.count({ where: { ebayAccountId, matchStatus: "confirmed" } }),
    prisma.importedListing.count({ where: { ebayAccountId, matchStatus: "review" } }),
    prisma.importedListing.count({ where: { ebayAccountId, matchStatus: "unmatched" } }),
  ]);

  await prisma.listingImport.update({
    where: { id: latest.id },
    data: { confirmedCount: confirmed, reviewCount: review, unmatchedCount: unmatched },
  });
}
