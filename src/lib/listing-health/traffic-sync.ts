// Mağazanın aktif ilanlarının trafik verisini (son 30 gün) eBay'den çekip Listing'e yazar.
// 100K ilana dayanıklı: ilanlar cursor ile 1000'lik sayfalar, eBay çağrıları 200'lük parçalar,
// yazmalar aynı değerleri paylaşan satırlar için tek updateMany (özellikle "sıfır trafik" toplu).

import { prisma } from "@/lib/prisma";
import { DB_CHUNK, DB_CONCURRENCY, chunk, runBatched } from "@/lib/batch";
import { getTrafficReport, TRAFFIC_IDS_PER_CALL, type TrafficRow } from "@/lib/ebay/analytics";

const PAGE_SIZE = 1000;

export interface TrafficSyncResult {
  updated: number;
  apiCalls: number;
  error?: string;
  scopeMissing?: boolean;
}

interface TrafficData {
  impressions30d: number;
  views30d: number;
  sales30d: number;
  ctrPct: number | null;
}

/** Aynı değerleri paylaşan ilan ID'lerini grupla → tek updateMany. */
export function groupByTraffic(
  ids: readonly string[],
  rows: ReadonlyMap<string, TrafficRow>
): Map<string, { data: TrafficData; listingIds: string[] }> {
  const groups = new Map<string, { data: TrafficData; listingIds: string[] }>();
  for (const id of ids) {
    const r = rows.get(id);
    // Rapor yok = eBay o ilana 30 günde gösterim kaydetmemiş → sıfır
    const data: TrafficData = r
      ? { impressions30d: r.impressions, views30d: r.views, sales30d: r.transactions, ctrPct: r.ctrPct }
      : { impressions30d: 0, views30d: 0, sales30d: 0, ctrPct: null };
    const key = `${data.impressions30d}|${data.views30d}|${data.sales30d}|${data.ctrPct ?? "n"}`;
    const g = groups.get(key);
    if (g) g.listingIds.push(id);
    else groups.set(key, { data, listingIds: [id] });
  }
  return groups;
}

async function writeGroups(
  ebayAccountId: string,
  groups: Map<string, { data: TrafficData; listingIds: string[] }>,
  now: Date
): Promise<number> {
  const jobs: Array<{ data: TrafficData; ids: string[] }> = [];
  for (const g of groups.values()) {
    for (const part of chunk(g.listingIds, DB_CHUNK)) jobs.push({ data: g.data, ids: part });
  }
  const counts = await runBatched(jobs, DB_CONCURRENCY, async (j) => {
    const res = await prisma.listing.updateMany({
      // pending_approval/ended'a dokunulmaz; varyasyon üyeleri aynı ebayListingId'yi paylaşır
      where: { ebayAccountId, status: "active", ebayListingId: { in: j.ids } },
      data: { ...j.data, trafficAt: now },
    });
    return res.count;
  });
  return counts.reduce((a, b) => a + b, 0);
}

export async function refreshStoreTraffic(
  account: { id: string; marketplace: string },
  now: Date = new Date()
): Promise<TrafficSyncResult> {
  let updated = 0;
  let apiCalls = 0;
  let cursor: string | undefined;

  for (;;) {
    const page = await prisma.listing.findMany({
      where: { ebayAccountId: account.id, status: "active", ebayListingId: { not: null } },
      select: { id: true, ebayListingId: true },
      orderBy: { id: "asc" },
      take: PAGE_SIZE,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    if (page.length === 0) break;
    cursor = page[page.length - 1].id;

    const uniqueIds = [
      ...new Set(page.map((l) => l.ebayListingId).filter((x): x is string => Boolean(x) && /^\d{6,20}$/.test(x!))),
    ];
    for (const ids of chunk(uniqueIds, TRAFFIC_IDS_PER_CALL)) {
      const report = await getTrafficReport(account.id, account.marketplace, ids, now);
      apiCalls++;
      if (!report.ok) {
        // Bu mağazada rapor alınamıyor → yarım veriyle karar verilmesin, dur.
        return { updated, apiCalls, error: report.error, scopeMissing: report.scopeMissing };
      }
      const byId = new Map(report.data.map((r) => [r.listingId, r]));
      updated += await writeGroups(account.id, groupByTraffic(ids, byId), now);
    }
    if (page.length < PAGE_SIZE) break;
  }
  return { updated, apiCalls };
}
