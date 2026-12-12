// İçe aktarılan ilanlar için Amazon başlık araması — DB/kuyruk orkestrasyonu.
// Saf mantık (sorgu üretimi, aday sıralama, karar) asin-search.ts'te; burası yalnız I/O.
//
// Akış (import-asin-search job'ı 10 dk'da bir çağırır):
//   1) processSearchResults : "searching" ilanlardan ScanRequest'i done/failed olanları al
//      (run başına en fazla SEARCH_BATCH), sonucu ilana uygula:
//        aday bulundu → "pending" (+detectedAsin) ve MEVCUT doğrulama yoluna devret
//                       (verify-import-match → verifyMatch → decideMatch)
//        aday yok     → "unmatched" ("Amazon aramasında eşleşen ürün bulunamadı")
//        arama failed → "unmatched" ("Arama yapılamadı")
//      Request hâlâ pending/leased ise ilan "searching" kalır (eklenti kapalıysa günlerce).
//   2) requeueOldUnmatched : eski import'lardan kalan "unmatched" ilanları kademeli (run
//      başına REQUEUE_BATCH) aramaya al. Aynı ilan 7 günde en fazla bir kez aranır (searchedAt).
//
// ÖLÇEK: hiçbir sorgu sınırsız değil (take/LIMIT), DB yazmaları runBatched/chunk ile.

import { prisma } from "@/lib/prisma";
import { chunk, runBatched, DB_CHUNK, DB_CONCURRENCY } from "@/lib/batch";
import { extractAsinFromSku } from "@/lib/ebay/asin-matcher";
import {
  buildSearchQuery,
  decideSearchOutcome,
  RESEARCH_COOLDOWN_MS,
  REASON_SEARCHING,
  REASON_SEARCH_FAILED,
  REASON_TITLE_TOO_SHORT,
  type SearchOutcome,
} from "@/lib/ebay/asin-search";
import { cleanValue } from "@/lib/scanner/requests";
import { enqueueSearchQueries, enqueueVerificationForIds } from "@/lib/ebay/listing-import";

/** Run başına sonucu uygulanacak en fazla "searching" ilan. */
export const SEARCH_BATCH = 500;
/** Sonuç JSON'ları büyük olabilir (≤2MB) → ilanlar bu boyutlu gruplarla işlenir (bellek). */
const RESULT_CHUNK = 100;
/** Run başına aramaya alınacak eski "unmatched" ilan sayısı. */
export const REQUEUE_BATCH = 1000;
/** Bekleyen ("searching") arama sayısı bu sınırı aşmışsa eski ilanlar yeni aramaya alınmaz
 *  (eklenti yetişemiyorken kuyruk şişmesin). Yeni import keşfi bu sınırdan etkilenmez. */
export const MAX_SEARCH_BACKLOG = 5000;

export interface SearchRunStats {
  examined: number;
  pending: number;
  unmatched: number;
  requeued: number;
  shortTitle: number;
  skuAsinFound: number;
}

// ─── 1) Biten aramaların sonucunu uygula ───────────────────────────────────────

interface ReadyRow {
  id: string;
}

/**
 * Arama isteği done/failed olan "searching" ilanların id'leri (en eski arama önce).
 * Raw SQL: "bekleyen ilanlar kuyruğun başında birikip bitenleri aç bırakmasın" diye
 * ilan↔ScanRequest eşlemesi (market+value) veritabanında yapılır; (kind,market,value)
 * unique indeksi sayesinde EXISTS her ilan için tek indeks araması.
 */
async function findReadyListingIds(take: number): Promise<string[]> {
  const rows = await prisma.$queryRaw<ReadyRow[]>`
    SELECT il."id"
    FROM "ImportedListing" il
    WHERE il."matchStatus" = 'searching'
      AND il."searchQuery" IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM "ScanRequest" sr
        WHERE sr."kind" = 'keyword'
          AND sr."market" = il."amazonMarket"
          AND sr."value" = il."searchQuery"
          AND sr."status" IN ('done', 'failed')
      )
    ORDER BY il."searchedAt" ASC NULLS FIRST
    LIMIT ${take}
  `;
  return rows.map((r) => r.id);
}

type FinishedRequest = { status: "done" | "failed"; result: unknown };

const requestKey = (market: string, value: string): string => `${market}\u0000${value}`;

/** Bir ilan grubunun arama isteklerini (done/failed) tek-iki sorguyla getirir. */
async function loadFinishedRequests(
  listings: ReadonlyArray<{ amazonMarket: string; searchQuery: string | null }>
): Promise<Map<string, FinishedRequest>> {
  const byMarket = new Map<string, Set<string>>();
  for (const l of listings) {
    if (!l.searchQuery) continue;
    const set = byMarket.get(l.amazonMarket) ?? new Set<string>();
    set.add(l.searchQuery);
    byMarket.set(l.amazonMarket, set);
  }

  const out = new Map<string, FinishedRequest>();
  for (const [market, values] of byMarket) {
    for (const part of chunk([...values], DB_CHUNK)) {
      const rows = await prisma.scanRequest.findMany({
        where: { kind: "keyword", market, value: { in: part }, status: { in: ["done", "failed"] } },
        select: { value: true, status: true, result: true },
      });
      for (const r of rows) {
        out.set(requestKey(market, r.value), { status: r.status as "done" | "failed", result: r.result });
      }
    }
  }
  return out;
}

/**
 * Biten aramaları ilanlara uygular. Güvenli: durum güncellemesi yalnız hâlâ "searching"
 * olan satıra yapılır (eşzamanlı çalışma/elle değişiklik ezilmez).
 * @returns incelenen / pending'e geçen / unmatched'e düşen sayılar.
 */
export async function processSearchResults(limit: number = SEARCH_BATCH): Promise<Pick<SearchRunStats, "examined" | "pending" | "unmatched">> {
  const ids = await findReadyListingIds(limit);
  const stats = { examined: 0, pending: 0, unmatched: 0 };
  const pendingByAccount = new Map<string, string[]>();

  for (const part of chunk(ids, RESULT_CHUNK)) {
    const listings = await prisma.importedListing.findMany({
      where: { id: { in: part }, matchStatus: "searching" },
      select: { id: true, ebayAccountId: true, title: true, price: true, currency: true, amazonMarket: true, searchQuery: true },
    });
    const requests = await loadFinishedRequests(listings);

    const decided = listings.flatMap((l) => {
      const req = l.searchQuery ? requests.get(requestKey(l.amazonMarket, l.searchQuery)) : undefined;
      return req ? [{ listing: l, outcome: decideSearchOutcome(l, req) }] : [];
    });

    const applied = await runBatched(decided, DB_CONCURRENCY, async ({ listing, outcome }) => {
      const res = await prisma.importedListing.updateMany({
        where: { id: listing.id, matchStatus: "searching" },
        data: outcomeData(outcome),
      });
      return res.count > 0 ? { listing, outcome } : null;
    });

    for (const a of applied) {
      if (!a) continue;
      stats.examined++;
      if (a.outcome.matchStatus === "pending") {
        stats.pending++;
        const arr = pendingByAccount.get(a.listing.ebayAccountId) ?? [];
        arr.push(a.listing.id);
        pendingByAccount.set(a.listing.ebayAccountId, arr);
      } else {
        stats.unmatched++;
      }
    }
  }

  // ASIN'i bulunanları MEVCUT doğrulama yoluna devret (kota/dondurma kuralları orada).
  // Hata olsa bile ilanlar "pending" kalır; satıcı "Amazon'da Doğrula" ile sonra alabilir.
  for (const [accountId, accountIds] of pendingByAccount) {
    try {
      await enqueueVerificationForIds(accountId, accountIds);
    } catch (err) {
      console.error(`[import-asin-search] doğrulama kuyruğa alınamadı (hesap ${accountId}):`, err);
    }
  }
  return stats;
}

function outcomeData(o: SearchOutcome) {
  return {
    matchStatus: o.matchStatus,
    detectedAsin: o.detectedAsin,
    matchConfidence: o.matchConfidence,
    matchReason: o.matchReason,
  };
}

// ─── 2) Eski "unmatched" ilanları kademeli aramaya al ──────────────────────────

/**
 * Önceki import'lardan kalan, ASIN'siz "unmatched" ilanları aramaya alır (run başına en
 * fazla `limit`). Uygunluk: hiç aranmamış (searchedAt null) VEYA son arama "Arama yapılamadı"
 * ile bitmiş ve 7 gün geçmiş. Frozen (erişimi bitmiş) mağazalar atlanır.
 *  - SKU'sunda sonradan ASIN çıkmışsa → "pending" (doğrulamaya).
 *  - Başlık aramaya yetmiyorsa → unmatched kalır ama searchedAt işaretlenir (her run'da
 *    aynı satırlar kontenjanı doldurmasın).
 *  - Aksi halde → "searching" + sorgu kuyruğa alınır (önce kuyruk, sonra durum yazılır).
 */
export async function requeueOldUnmatched(limit: number = REQUEUE_BATCH): Promise<Pick<SearchRunStats, "requeued" | "shortTitle" | "skuAsinFound">> {
  const stats = { requeued: 0, shortTitle: 0, skuAsinFound: 0 };

  const backlog = await prisma.importedListing.count({ where: { matchStatus: "searching" } });
  if (backlog >= MAX_SEARCH_BACKLOG) return stats;

  const now = new Date();
  const cutoff = new Date(now.getTime() - RESEARCH_COOLDOWN_MS);
  const rows = await prisma.importedListing.findMany({
    where: {
      matchStatus: "unmatched",
      detectedAsin: null,
      title: { not: null },
      OR: [{ searchedAt: null }, { searchedAt: { lt: cutoff }, matchReason: REASON_SEARCH_FAILED }],
      ebayAccount: { OR: [{ paidUntil: { gt: now } }, { trialEndsAt: { gt: now } }] },
    },
    select: { id: true, ebayAccountId: true, ebaySku: true, title: true, amazonMarket: true },
    orderBy: { createdAt: "asc" },
    take: Math.min(limit, MAX_SEARCH_BACKLOG - backlog),
  });
  if (rows.length === 0) return stats;

  const toSearch: Array<{ id: string; market: string; query: string }> = [];
  const skuAsin: Array<{ id: string; accountId: string; asin: string }> = [];
  const tooShort: string[] = [];
  for (const r of rows) {
    const asin = extractAsinFromSku(r.ebaySku);
    if (asin) {
      skuAsin.push({ id: r.id, accountId: r.ebayAccountId, asin });
      continue;
    }
    const q = buildSearchQuery(r.title);
    const clean = q ? cleanValue("keyword", q) : null;
    if (clean) toSearch.push({ id: r.id, market: r.amazonMarket, query: clean });
    else tooShort.push(r.id);
  }

  // 1) Sorguları ÖNCE kuyruğa al (eski-bayat sonuç "done" görünüp erken uygulanmasın).
  await enqueueSearchQueries(toSearch.map((t) => ({ market: t.market, query: t.query })));

  // 2) Durumları yaz (sınırlı eşzamanlılık).
  await runBatched(toSearch, DB_CONCURRENCY, (t) =>
    prisma.importedListing.updateMany({
      where: { id: t.id, matchStatus: "unmatched" },
      data: { matchStatus: "searching", searchQuery: t.query, searchedAt: now, matchReason: REASON_SEARCHING },
    })
  );
  for (const part of chunk(tooShort, DB_CHUNK)) {
    await prisma.importedListing.updateMany({
      where: { id: { in: part }, matchStatus: "unmatched" },
      data: { searchedAt: now, matchReason: REASON_TITLE_TOO_SHORT },
    });
  }
  await runBatched(skuAsin, DB_CONCURRENCY, (s) =>
    prisma.importedListing.updateMany({
      where: { id: s.id, matchStatus: "unmatched" },
      data: { matchStatus: "pending", detectedAsin: s.asin, matchReason: "ASIN bulundu — Amazon doğrulaması bekliyor" },
    })
  );
  const skuByAccount = new Map<string, string[]>();
  for (const s of skuAsin) skuByAccount.set(s.accountId, [...(skuByAccount.get(s.accountId) ?? []), s.id]);
  for (const [accountId, ids] of skuByAccount) {
    try {
      await enqueueVerificationForIds(accountId, ids);
    } catch (err) {
      console.error(`[import-asin-search] SKU-ASIN doğrulaması kuyruğa alınamadı (hesap ${accountId}):`, err);
    }
  }

  stats.requeued = toSearch.length;
  stats.shortTitle = tooShort.length;
  stats.skuAsinFound = skuAsin.length;
  return stats;
}

/** Job girişi: önce biten aramalar, sonra eski ilanların kademeli toparlanması. */
export async function runImportAsinSearch(): Promise<SearchRunStats> {
  const results = await processSearchResults();
  const requeue = await requeueOldUnmatched();
  return { ...results, ...requeue };
}
