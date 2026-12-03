// Rakip reklam analizi hattı (ücretli, kredi cüzdanından).
//
// BAŞLAT (istekte, ~2 sn): kredi ATOMİK düşer → aynı terim son 24 saatte
//   tarandıysa sonuç kopyalanır (Apify'a gidilmez) → değilse Apify run başlar.
// İLERLET (UI yokladıkça): run bitti mi? → bittiyse TEK yoklama "analyzing"e
//   geçirip reklamları eşler/sıralar + Haiku özeti → completed.
// Teknik hata ya da 10 dk zaman aşımı → kredi BİR KEZ iade. Sıfır reklam hata
// DEĞİL (geçerli sonuç: "bu terimde rekabet düşük").
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";
import { creditBalance, debitBalance, writeLedger } from "@/lib/credit-wallet";
import { abortRun, getDatasetItems, getRunState, isApifyConfigured, startAdLibraryRun } from "./apify";
import { analyzeCompetitorAds, mapApifyMetaAd, rankAds, type CompetitorAd } from "./analyze";

// Kaynak maliyet: Apify ≤$0.2 tavan (genelde ~$0.03-0.08) + Haiku ~$0.01
export const COMPETITOR_SCAN_PRICE_USD = 0.5;
const CACHE_MS = 24 * 60 * 60 * 1000;
const MAX_SCAN_MS = 10 * 60 * 1000;
const ACTIVE_STATUSES = ["scanning", "analyzing"];

export function isCompetitorAdsConfigured(): boolean {
  return isApifyConfigured();
}

function json(value: unknown): Prisma.InputJsonValue {
  return value as Prisma.InputJsonValue;
}

/**
 * Krediyi ATOMİK düşer + tarama kaydını açar. Aynı terim son 24 saatte başarıyla
 * tarandıysa sonuç kopyalanır (cached=true, Apify çağrılmaz). Bakiye yetmezse null.
 */
export async function chargeAndCreateScan(
  userId: string,
  listingId: string,
  keyword: string
): Promise<{ scanId: string; cached: boolean } | null> {
  const recent = await prisma.competitorAdScan.findFirst({
    where: { keyword, status: "completed", completedAt: { gte: new Date(Date.now() - CACHE_MS) } },
    orderBy: { completedAt: "desc" },
    select: { ads: true, analysis: true },
  });

  return prisma.$transaction(async (tx) => {
    if (!(await debitBalance(tx, userId, COMPETITOR_SCAN_PRICE_USD))) return null;
    const scan = await tx.competitorAdScan.create({
      data: {
        userId,
        listingId,
        keyword,
        priceUsd: COMPETITOR_SCAN_PRICE_USD,
        ...(recent
          ? {
              status: "completed",
              ads: json(recent.ads ?? []),
              analysis: recent.analysis === null ? undefined : json(recent.analysis),
              completedAt: new Date(),
            }
          : {}),
      },
      select: { id: true },
    });
    await writeLedger(tx, {
      userId,
      amountUsd: -COMPETITOR_SCAN_PRICE_USD,
      type: "competitor_ads",
      refId: scan.id,
      note: `Rakip reklam analizi: ${keyword}`,
    });
    return { scanId: scan.id, cached: Boolean(recent) };
  });
}

async function refundOnce(scanId: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const gate = await tx.competitorAdScan.updateMany({ where: { id: scanId, refunded: false }, data: { refunded: true } });
    if (gate.count === 0) return;
    const scan = await tx.competitorAdScan.findUnique({ where: { id: scanId }, select: { userId: true, priceUsd: true } });
    if (!scan) return;
    await creditBalance(tx, scan.userId, scan.priceUsd);
    await writeLedger(tx, {
      userId: scan.userId,
      amountUsd: scan.priceUsd,
      type: "refund",
      refId: scanId,
      note: "Rakip reklam analizi başarısız — iade",
    });
  });
}

/** Yalnız hâlâ sürmekte olan taramayı düşürür ve iade eder. */
async function fail(scanId: string, error: string): Promise<void> {
  const res = await prisma.competitorAdScan.updateMany({
    where: { id: scanId, status: { in: ACTIVE_STATUSES } },
    data: { status: "failed", error, completedAt: new Date() },
  });
  if (res.count > 0) await refundOnce(scanId);
}

/** Apify run'ını başlatır. Hata → iade. */
export async function startScan(scanId: string, keyword: string): Promise<void> {
  try {
    const runId = await startAdLibraryRun(keyword);
    await prisma.competitorAdScan.update({ where: { id: scanId }, data: { apifyRunId: runId } });
  } catch (err) {
    console.warn(`[competitor-ads] başlatılamadı (${scanId}):`, err instanceof Error ? err.message : err);
    await fail(scanId, "Tarama başlatılamadı — kredin iade edildi.");
  }
}

export interface ScanRow {
  id: string;
  keyword: string;
  status: string;
  apifyRunId: string | null;
  createdAt: Date;
}

/** Run bitti → reklamları eşle/sırala + AI özeti → completed. Yalnız BİR yoklama yapar. */
async function finalize(scan: ScanRow, datasetId: string): Promise<void> {
  const claim = await prisma.competitorAdScan.updateMany({
    where: { id: scan.id, status: "scanning" },
    data: { status: "analyzing" },
  });
  if (claim.count === 0) return;

  try {
    const items = await getDatasetItems(datasetId);
    const now = new Date();
    const ads = rankAds(items.map((raw) => mapApifyMetaAd(raw, now)).filter((a): a is CompetitorAd => a !== null));
    const analysis = await analyzeCompetitorAds(scan.keyword, ads, (m) => console.warn(`[competitor-ads] ${scan.id}: ${m}`));
    await prisma.competitorAdScan.updateMany({
      where: { id: scan.id, status: "analyzing" },
      data: {
        status: "completed",
        ads: json(ads),
        analysis: analysis ? json(analysis) : undefined,
        completedAt: new Date(),
      },
    });
  } catch (err) {
    console.warn(`[competitor-ads] sonuç işlenemedi (${scan.id}):`, err instanceof Error ? err.message : err);
    await fail(scan.id, "Reklamlar işlenemedi — kredin iade edildi.");
  }
}

/** UI yokladıkça çağrılır; taramayı bir adım ilerletir (çağıran güncel satırı yeniden okur). */
export async function advanceScan(scan: ScanRow): Promise<void> {
  if (!ACTIVE_STATUSES.includes(scan.status)) return;

  if (scan.status === "scanning" && scan.apifyRunId) {
    try {
      const state = await getRunState(scan.apifyRunId);
      if (state.kind === "finished") await finalize(scan, state.datasetId);
      else if (state.kind === "failed") await fail(scan.id, "Reklam kütüphanesi taranamadı — kredin iade edildi.");
    } catch (err) {
      // Geçici hata — sonraki yoklamada tekrar (zaman aşımı aşağıda yakalar)
      console.warn(`[competitor-ads] yoklama hatası (${scan.id}):`, err instanceof Error ? err.message : err);
    }
  }

  if (Date.now() - scan.createdAt.getTime() > MAX_SCAN_MS) {
    if (scan.apifyRunId) await abortRun(scan.apifyRunId);
    await fail(scan.id, "Tarama zaman aşımına uğradı — kredin iade edildi.");
  }
}
