// "İlanlarımı yeniden kontrol et": eBay'de bitmiş/silinmiş ilanı bizde kapatır. eBay'e hiçbir yazma isteği gitmez.
import { prisma } from "@/lib/prisma";
import { getValidToken } from "@/lib/ebay/oauth";
import { fetchActiveListingsPage, fetchItemEnded } from "@/lib/ebay/trading";
import { ebayListingRecheckQueue, type EbayListingRecheckJobData } from "@/lib/queues";
import { releaseOnce } from "@/lib/rate-limit";
import { chunk, DB_CHUNK, runBatched } from "@/lib/batch";

export const LISTING_RECHECK_EVENT = "listing_recheck";
export const VERIFY_MAX = 300;
const VERIFY_CONCURRENCY = 5;
const STALE_MS = 60 * 60 * 1000;
const OPEN = ["active", "paused"];
const INCOMPLETE_MESSAGE = "eBay listesi tam okunamadı. Hiçbir ilan kapatılmadı, hakkın yanmadı.";

/** Tüm aktif sayfalar; liste eksikse/toplam bilinmiyorsa null (eksik listeyle kapatma yapılmaz). */
async function fetchAllActiveIds(token: string, marketplace: string): Promise<Set<string> | null> {
  const ids = new Set<string>();
  let totalEntries = 0;
  let totalPages = 1;
  for (let pageNumber = 1; pageNumber <= totalPages; pageNumber++) {
    const page = await fetchActiveListingsPage({ accessToken: token, marketplace, pageNumber });
    const known = page.totalEntries !== null && page.totalPages !== null;
    if ((page.ack !== "Success" && page.ack !== "Warning") || !known) return null;
    // Okuma sırasında toplam büyürse büyük olan esas alınır
    totalEntries = Math.max(totalEntries, page.totalEntries as number);
    totalPages = page.totalPages as number;
    for (const l of page.listings) ids.add(l.ebayItemId);
  }
  return ids.size >= totalEntries ? ids : null;
}

/** Bizde açık görünüp eBay listesinde olmayan ItemID'ler. */
async function findMissing(ebayAccountId: string, onEbay: Set<string>): Promise<string[]> {
  const missing = new Set<string>();
  let cursor: string | undefined;
  for (;;) {
    const rows = await prisma.listing.findMany({
      where: { ebayAccountId, status: { in: OPEN }, ebayListingId: { not: null } },
      select: { id: true, ebayListingId: true },
      orderBy: { id: "asc" },
      take: DB_CHUNK,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    for (const r of rows) if (r.ebayListingId && !onEbay.has(r.ebayListingId)) missing.add(r.ebayListingId);
    if (rows.length < DB_CHUNK) return [...missing];
    cursor = rows[rows.length - 1].id;
  }
}

async function closeListings(ebayAccountId: string, itemIds: string[]): Promise<number> {
  let closed = 0;
  for (const part of chunk(itemIds, DB_CHUNK)) {
    const r = await prisma.listing.updateMany({
      where: { ebayAccountId, ebayListingId: { in: part }, status: { in: OPEN } },
      data: { status: "ended", endedReason: "ebay_removed", endedAt: new Date(), currentQty: 0 },
    });
    closed += r.count;
  }
  return closed;
}

async function recheck(ebayAccountId: string): Promise<{ closed: number; message: string } | null> {
  const account = await prisma.ebayAccount.findUnique({ where: { id: ebayAccountId }, select: { marketplace: true } });
  if (!account) return null;
  const token = await getValidToken(ebayAccountId);
  const onEbay = await fetchAllActiveIds(token, account.marketplace);
  if (!onEbay) return null;
  const missing = await findMissing(ebayAccountId, onEbay);
  // shortcut: her çalıştırma ilk VERIFY_MAX adaya bakar; yayında çıkan aday çok olursa imleç tut
  const checked = missing.slice(0, VERIFY_MAX);
  const verdicts = await runBatched(checked, VERIFY_CONCURRENCY, (itemId) =>
    fetchItemEnded(account.marketplace, token, itemId).catch(() => false)
  );
  const closed = await closeListings(ebayAccountId, checked.filter((_, i) => verdicts[i]));
  const rest = missing.length - checked.length;
  const message =
    `${closed} ilan kapatıldı. eBay'de ${onEbay.size} ilan yayında.` +
    (rest > 0 ? ` ${rest} ilan daha kontrol bekliyor, yarın tekrar bas.` : "");
  return { closed, message };
}

export async function runListingRecheck({ ebayAccountId, eventId }: EbayListingRecheckJobData): Promise<void> {
  const result = await recheck(ebayAccountId).catch((err: unknown) => {
    console.error("[listing-recheck]", err instanceof Error ? err.message : err);
    return null;
  });
  if (!result) await releaseOnce(`recheck-listings:${ebayAccountId}`);
  await prisma.listingEvent.update({
    where: { id: eventId },
    data: { newValue: result ? result.closed : -1, detail: result ? result.message : INCOMPLETE_MESSAGE },
  });
}

export interface ListingRecheckStatus {
  state: "none" | "running" | "done" | "error";
  message: string | null;
  at: Date | null;
}

export async function getListingRecheckStatus(ebayAccountId: string): Promise<ListingRecheckStatus> {
  const last = await prisma.listingEvent.findFirst({
    where: { ebayAccountId, type: LISTING_RECHECK_EVENT },
    orderBy: { createdAt: "desc" },
    select: { newValue: true, detail: true, createdAt: true },
  });
  if (!last) return { state: "none", message: null, at: null };
  const at = last.createdAt;
  if (last.newValue === null) {
    return Date.now() - at.getTime() < STALE_MS
      ? { state: "running", message: last.detail, at }
      : { state: "error", message: "Kontrol yarıda kaldı.", at };
  }
  return { state: last.newValue < 0 ? "error" : "done", message: last.detail, at };
}

/** İşi kuyruğa atar; zaten süren iş varsa false. */
export async function startListingRecheck(userId: string, ebayAccountId: string): Promise<boolean> {
  if ((await getListingRecheckStatus(ebayAccountId)).state === "running") return false;
  const event = await prisma.listingEvent.create({
    data: { userId, ebayAccountId, type: LISTING_RECHECK_EVENT, detail: "İlanların eBay ile karşılaştırılıyor." },
  });
  try {
    await ebayListingRecheckQueue.add("ebay-listing-recheck", { ebayAccountId, eventId: event.id }, { jobId: `listing-recheck-${event.id}` });
  } catch (err) {
    await prisma.listingEvent.update({ where: { id: event.id }, data: { newValue: -1, detail: "Kontrol başlatılamadı." } });
    throw err;
  }
  return true;
}
