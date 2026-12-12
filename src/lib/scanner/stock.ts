// Eklentiyle stok kontrolü: eklenti kuyruktan ürün KİRALAR (20 dk), Amazon sayfasını okur,
// sonucu yollar → sonuç poll-product işine "hazır veri" olarak verilir (eBay fiyat/stok
// güncellemesi, duraklatma, oto-açma aynı yerde kalır). En uzun süredir bakılmayan önce.

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { pollProductQueue } from "@/lib/queues";
import { normalizeExtensionStock, type ExtensionStockRaw } from "@/lib/scanner/normalize";
import { recordWork, type ScannerAgentRow } from "@/lib/scanner/agents";

const LEASE_MS = 20 * 60_000;
export const MAX_LEASE = 25;

const TRACKABLE: Prisma.ProductWhereInput = {
  listings: { some: { OR: [{ ebayListingId: { not: null }, status: { not: "ended" } }, { status: "active" }, { status: "paused", lastEbayError: null }] } },
  NOT: { status: "paused", pauseReason: "manual" },
};

/** Sıcak (hot) ürün bu süreden uzun süredir taranmadıysa kiralamada öne alınır. */
const HOT_RESCAN_MS = 15 * 60_000;

export async function leaseStockBatch(agent: ScannerAgentRow, limit: number) {
  const now = new Date();
  const take = Math.min(Math.max(limit, 1), MAX_LEASE);
  const free: Prisma.ProductWhereInput = { OR: [{ scanLeaseUntil: null }, { scanLeaseUntil: { lt: now } }] };
  const base: Prisma.ProductWhereInput[] = [TRACKABLE, { amazonMarket: agent.market }, free];
  const byAge = [{ lastScrapedAt: { sort: "asc", nulls: "first" } }] as const;

  // Önce vakti gelmiş sıcak ürünler, kalan yer en uzun süredir bakılmayanlarla dolar
  const hot = await prisma.product.findMany({
    where: {
      AND: [...base, { pollTier: "hot" }, { OR: [{ lastScrapedAt: null }, { lastScrapedAt: { lt: new Date(now.getTime() - HOT_RESCAN_MS) } }] }],
    },
    orderBy: [...byAge],
    take,
    select: { id: true },
  });
  const rest =
    hot.length >= take
      ? []
      : await prisma.product.findMany({
          where: { AND: [...base, { id: { notIn: hot.map((h) => h.id) } }] },
          orderBy: [...byAge],
          take: take - hot.length,
          select: { id: true },
        });
  const candidates = [...hot, ...rest];
  if (!candidates.length) return [];
  await prisma.product.updateMany({
    where: { id: { in: candidates.map((c) => c.id) }, OR: [{ scanLeaseUntil: null }, { scanLeaseUntil: { lt: now } }] },
    data: { scanLeaseUntil: new Date(now.getTime() + LEASE_MS), scanLeasedBy: agent.id },
  });
  const mine = await prisma.product.findMany({
    where: { id: { in: candidates.map((c) => c.id) }, scanLeasedBy: agent.id },
    select: { id: true, asin: true, amazonMarket: true },
  });
  return mine.map((p) => ({ productId: p.id, asin: p.asin, market: p.amazonMarket }));
}

export interface StockResultInput extends ExtensionStockRaw {
  productId: string;
}

export async function submitStockResults(agent: ScannerAgentRow, results: StockResultInput[]) {
  let accepted = 0;
  for (const r of results) {
    // Yalnız bu eklentiye KİRALANMIŞ ürünün sonucu kabul edilir; kabulde kira atomik temizlenir
    // (kirası başkasına geçmiş / hiç kiralanmamış ürüne sahte sonuç yazılamaz, çift gönderim de elenir)
    const claim = await prisma.product.updateMany({
      where: { id: r.productId, asin: r.asin, amazonMarket: agent.market, scanLeasedBy: agent.id },
      data: { scanLeaseUntil: null, scanLeasedBy: null },
    });
    if (claim.count === 0) continue;
    const product = await prisma.product.findFirst({ where: { id: r.productId }, select: { id: true, status: true } });
    if (!product) continue;
    const scraped = normalizeExtensionStock(r);
    if (scraped.stockStatus === "unknown" && scraped.price === null) {
      // Sayfa okunamadı — ürünü bir sonraki eklentiye bırak (bayat-veri koruması devrede)
      await prisma.product.update({ where: { id: product.id }, data: { lastScrapeError: "Eklenti sayfayı okuyamadı" } });
      continue;
    }
    await pollProductQueue.add(
      "poll-product",
      { productId: product.id, recovery: product.status === "paused", prefetched: scraped, source: "extension" },
      { jobId: `ext-${product.id}-${Math.floor(Date.now() / 60_000)}` }
    );
    accepted++;
  }
  await recordWork(agent.id, results.length, agent);
  return { accepted };
}
