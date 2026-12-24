// "1688'de Ara": 1688 girişi istediği için eklenti yerine Apify servisi arar; run bekletilmez, sayfa yokladıkça ilerler.
import { prisma } from "@/lib/prisma";
import { apifyFetch, getRunState } from "@/lib/competitor-ads/apify";
import { IMAGE_URL, matchItemSchema, saveMatch } from "@/lib/etsy/radar-match";

const ACTOR_ID = "scrapewise~alibaba-1688-scraper";
const PER_PHRASE = 50;
const PRODUCTS_PER_USD = 1000;
const RUN_TIMEOUT_SECS = 180;

export function toMatchItems(rows: unknown[]) {
  const items = [];
  for (const raw of rows) {
    if (!raw || typeof raw !== "object") continue;
    const row = raw as Record<string, unknown>;
    if (row.errorCode != null && String(row.errorCode).trim()) continue;
    const price = typeof row.price === "number" && Number.isFinite(row.price) ? row.price : null;
    const image = typeof row.imageUrl === "string" && row.imageUrl.length <= 500 && IMAGE_URL.test(row.imageUrl) ? row.imageUrl : null;
    const parsed = matchItemSchema.safeParse({
      productId: String(row.offerId),
      title: typeof row.title === "string" ? row.title.trim().slice(0, 300) : "",
      imageUrl: image,
      price,
      currency: price === null ? null : "CNY",
      soldCount: typeof row.soldCount === "number" && Number.isInteger(row.soldCount) ? row.soldCount : null,
    });
    if (parsed.success) items.push(parsed.data);
    if (items.length === 60) break;
  }
  return items;
}

export async function start1688(researchId: string): Promise<void> {
  const rows = await prisma.etsyRadarMatch.findMany({
    where: { researchId, source: "1688", status: "pending", apifyRunId: null },
    select: { id: true, query: true },
  });
  if (!rows.length) return;
  try {
    const charge = (rows.length * PER_PHRASE / PRODUCTS_PER_USD).toFixed(2);
    const params = new URLSearchParams({ timeout: String(RUN_TIMEOUT_SECS), maxTotalChargeUsd: charge });
    const json = await apifyFetch(`/acts/${ACTOR_ID}/runs?${params}`, {
      method: "POST",
      body: JSON.stringify({ keywords: rows.map((row) => row.query), maxItemsPerKeyword: PER_PHRASE, maxItems: rows.length * PER_PHRASE, excludeAds: true }),
    }) as { data?: { id?: string } };
    if (!json.data?.id) throw new Error("Apify run id dönmedi");
    await prisma.etsyRadarMatch.updateMany({ where: { id: { in: rows.map((row) => row.id) }, status: "pending", apifyRunId: null }, data: { apifyRunId: json.data.id } });
  } catch (error) {
    console.error("[etsy/radar-apify] run başlatılamadı", error);
    await prisma.etsyRadarMatch.updateMany({ where: { id: { in: rows.map((row) => row.id) }, status: "pending", apifyRunId: null }, data: { status: "failed", finishedAt: new Date() } });
  }
}

export async function advance1688(researchIds: string[]): Promise<void> {
  if (!researchIds.length) return;
  const rows = await prisma.etsyRadarMatch.findMany({
    where: { researchId: { in: researchIds }, source: "1688", status: "pending" },
    select: { id: true, query: true, apifyRunId: true, requestedAt: true },
  });
  const now = Date.now();
  // Eklenti döneminden kalan ya da yarıda kesilen satırlar; kullanıcı "Kalanları ara" ile yeniden başlatır.
  const stale = rows.filter((row) => !row.apifyRunId && now - row.requestedAt.getTime() > 120_000).map((row) => row.id);
  if (stale.length) await prisma.etsyRadarMatch.updateMany({ where: { id: { in: stale }, status: "pending", apifyRunId: null }, data: { status: "failed", finishedAt: new Date() } });
  const byRun = new Map<string, typeof rows>();
  for (const row of rows) if (row.apifyRunId) byRun.set(row.apifyRunId, [...(byRun.get(row.apifyRunId) ?? []), row]);
  for (const [runId, runRows] of byRun) {
    try {
      let state;
      try {
        state = await getRunState(runId);
      } catch (error) {
        if (runRows.some((row) => now - row.requestedAt.getTime() > 15 * 60_000)) {
          await prisma.etsyRadarMatch.updateMany({ where: { apifyRunId: runId, status: "pending" }, data: { status: "failed", finishedAt: new Date() } });
        } else console.warn("[etsy/radar-apify] run durumu okunamadı", error);
        continue;
      }
      if (state.kind === "running") continue;
      if (state.kind === "failed") {
        await prisma.etsyRadarMatch.updateMany({ where: { apifyRunId: runId, status: "pending" }, data: { status: "failed", finishedAt: new Date() } });
        continue;
      }
      const items = await apifyFetch(`/datasets/${encodeURIComponent(state.datasetId)}/items?clean=true&format=json&limit=${11 * PER_PHRASE}&fields=offerId,title,price,currency,imageUrl,soldCount,searchKeyword,errorCode`);
      // Aynı anda yoklayan iki sekmeden yalnız biri yazar.
      const claimed = await prisma.etsyRadarMatch.updateMany({ where: { apifyRunId: runId, status: "pending" }, data: { apifyRunId: null, requestedAt: new Date() } });
      if (!claimed.count) continue;
      const resultRows = Array.isArray(items) ? items as unknown[] : [];
      for (const match of runRows) {
        const matched = resultRows.filter((raw) => raw && typeof raw === "object" && typeof (raw as Record<string, unknown>).searchKeyword === "string" && ((raw as Record<string, unknown>).searchKeyword as string).trim() === match.query.trim());
        await saveMatch({ type: "match", matchId: match.id, items: toMatchItems(matched) });
      }
    } catch (error) {
      console.warn("[etsy/radar-apify] run sonuçları işlenemedi", error);
    }
  }
}
