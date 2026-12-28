// Onay modu ("manual"): worker ilanları "pending_approval" olarak hazırlar, eBay'e GÖNDERMEZ.
// Satıcı burada onaylar (→ mevcut yayın hattı: poll-product → publish-listing) ya da reddeder
// (→ ilan "ended"/"rejected" olur; ASIN havuza döner çünkü münhasırlık kapatılmamış ilana bakar).
//
// ÖLÇEK: tüm işlemler parçalı (chunk) ve istek başına en çok MAX_APPROVAL_BATCH ilan; olaylar createMany.

import { prisma } from "@/lib/prisma";
import { pollProductQueue } from "@/lib/queues";
import { chunk, DB_CHUNK, QUEUE_CHUNK } from "@/lib/batch";
import { limitInListings, maxUploadsByRoom, UNCOUNTED_LISTING_STATUSES } from "@/lib/ebay/upload-plan";
import { isLimitPaused, limitPauseReason } from "@/lib/ebay/limit-pause";
import { MAX_APPROVAL_BATCH } from "@/lib/ebay/upload-strategy";

export const PENDING_STATUS = "pending_approval";
const STAGGER_MS = 1500;
const PAGE_SIZE_DEFAULT = 50;
const PAGE_SIZE_MAX = 100;

export interface PendingItem {
  id: string;
  ebayAccountId: string;
  asin: string;
  title: string | null;
  imageUrl: string | null;
  /** Amazon maliyeti (kaynak pazar para biriminde). */
  cost: number | null;
  /** Hazırlanan eBay satış fiyatı. */
  ebayPrice: number | null;
  createdAt: Date;
}

export interface PendingPage {
  items: PendingItem[];
  nextCursor: string | null;
  /** Mağaza başına bekleyen sayısı (bu kullanıcının tümü). */
  countsByAccount: Record<string, number>;
  total: number;
}

/** Bekleyen ilanlar (cursor sayfalı) + mağaza başına sayaçlar (tek groupBy). */
export async function listPendingApprovals(
  userId: string,
  opts: { ebayAccountId?: string | null; cursor?: string | null; take?: number }
): Promise<PendingPage> {
  const take = Math.min(PAGE_SIZE_MAX, Math.max(1, opts.take ?? PAGE_SIZE_DEFAULT));
  const where = {
    userId,
    status: PENDING_STATUS,
    ...(opts.ebayAccountId ? { ebayAccountId: opts.ebayAccountId } : {}),
  };
  const [rows, grouped] = await Promise.all([
    prisma.listing.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: take + 1,
      ...(opts.cursor ? { cursor: { id: opts.cursor }, skip: 1 } : {}),
      select: {
        id: true,
        ebayAccountId: true,
        currentPrice: true,
        createdAt: true,
        product: { select: { asin: true, title: true, imageUrl: true, amazonPrice: true } },
      },
    }),
    prisma.listing.groupBy({
      by: ["ebayAccountId"],
      where: { userId, status: PENDING_STATUS },
      _count: { _all: true },
    }),
  ]);

  const hasMore = rows.length > take;
  const page = hasMore ? rows.slice(0, take) : rows;
  const countsByAccount: Record<string, number> = {};
  let total = 0;
  for (const g of grouped) {
    countsByAccount[g.ebayAccountId] = g._count._all;
    total += g._count._all;
  }
  return {
    items: page.map((r) => ({
      id: r.id,
      ebayAccountId: r.ebayAccountId,
      asin: r.product.asin,
      title: r.product.title,
      imageUrl: r.product.imageUrl,
      cost: r.product.amazonPrice,
      ebayPrice: r.currentPrice,
      createdAt: r.createdAt,
    })),
    nextCursor: hasMore ? page[page.length - 1].id : null,
    countsByAccount,
    total,
  };
}

export interface ApprovalResult {
  approved: number;
  /** Onaylanamayanlar ve sebepleri (ör. eBay limit odası yetmedi). */
  blocked: { reason: string; count: number }[];
}

interface PendingRow {
  id: string;
  productId: string;
  ebayAccountId: string;
}

/** Bu kullanıcıya ait, hâlâ bekleyen ilanları parçalı çeker (IN parçalanır). */
async function loadPending(userId: string, ids: readonly string[]): Promise<PendingRow[]> {
  const out: PendingRow[] = [];
  for (const part of chunk(ids, DB_CHUNK)) {
    out.push(
      ...(await prisma.listing.findMany({
        where: { id: { in: part }, userId, status: PENDING_STATUS },
        select: { id: true, productId: true, ebayAccountId: true },
      }))
    );
  }
  return out;
}

/** Mağaza başına bu istekte onaylanabilecek ilan sayısı + engel sebebi (limit odası, kalkan, aktiflik). */
async function approvalRoomByAccount(
  userId: string,
  accountIds: readonly string[]
): Promise<Map<string, { room: number; reason: string | null }>> {
  const [accounts, rows] = await Promise.all([
    prisma.ebayAccount.findMany({
      where: { id: { in: [...accountIds] }, userId },
      select: { id: true, isActive: true, shieldMode: true, limitPausedUntil: true, sellingLimitQty: true, sellingLimitAmount: true, sellingLimitQtyLeft: true, sellingLimitAmountLeft: true },
    }),
    prisma.listing.groupBy({
      by: ["ebayAccountId"],
      where: { ebayAccountId: { in: [...accountIds] }, status: { notIn: [...UNCOUNTED_LISTING_STATUSES] } },
      _count: { _all: true },
      _sum: { currentQty: true },
      _avg: { currentPrice: true },
    }),
  ]);
  const activeById = new Map(rows.map((r) => [r.ebayAccountId, { n: r._count._all, qty: r._sum.currentQty, avg: r._avg.currentPrice }]));
  const out = new Map<string, { room: number; reason: string | null }>();
  for (const a of accounts) {
    if (!a.isActive) { out.set(a.id, { room: 0, reason: "Mağaza pasif" }); continue; }
    if (a.shieldMode === "paused") { out.set(a.id, { room: 0, reason: "Hesap Kalkanı yüklemeyi durdurdu" }); continue; }
    if (a.limitPausedUntil && isLimitPaused(a.limitPausedUntil)) { out.set(a.id, { room: 0, reason: limitPauseReason(a.limitPausedUntil) }); continue; }
    const act = activeById.get(a.id);
    const eff = limitInListings({
      limitQty: a.sellingLimitQty,
      limitAmount: a.sellingLimitAmount,
      limitQtyLeft: a.sellingLimitQtyLeft,
      limitAmountLeft: a.sellingLimitAmountLeft,
      activeListings: act?.n ?? 0,
      listedQty: act?.qty,
      avgEbayPrice: act?.avg,
    });
    const room = maxUploadsByRoom(eff.qty, eff.used);
    out.set(a.id, { room, reason: room === 0 ? "eBay satış limiti odası yetmedi" : null });
  }
  return out;
}

async function writeEvents(
  userId: string,
  type: "approved" | "rejected",
  detail: string,
  rows: readonly PendingRow[]
): Promise<void> {
  for (const part of chunk(rows, DB_CHUNK)) {
    await prisma.listingEvent.createMany({
      data: part.map((r) => ({
        userId,
        ebayAccountId: r.ebayAccountId,
        listingId: r.id,
        productId: r.productId,
        type,
        detail,
      })),
    });
  }
}

/** İstek başına azami ilan kontrolü (API de zod ile uygular). */
function assertBatch(ids: readonly string[]): void {
  if (ids.length === 0 || ids.length > MAX_APPROVAL_BATCH) {
    throw new Error(`Tek istekte 1–${MAX_APPROVAL_BATCH} ilan işlenebilir`);
  }
}

/**
 * Seçili bekleyen ilanları onaylar: durum "active"/"pending_publish" olur (karşılaştır-ve-ayarla:
 * başka istek çoktan işlediyse atlanır) ve mevcut yayın hattına (poll-product) atılır.
 * eBay limit odası/Kalkan/pasif mağaza engeli olanlar bekleyenlerde KALIR ve `blocked`te raporlanır.
 */
export async function approveListings(userId: string, ids: readonly string[]): Promise<ApprovalResult> {
  assertBatch(ids);
  const pending = await loadPending(userId, [...new Set(ids)]);
  if (pending.length === 0) return { approved: 0, blocked: [] };
  const byAccount = new Map<string, PendingRow[]>();
  for (const p of pending) byAccount.set(p.ebayAccountId, [...(byAccount.get(p.ebayAccountId) ?? []), p]);

  const rooms = await approvalRoomByAccount(userId, [...byAccount.keys()]);
  const approvable: PendingRow[] = [];
  const blockedBy = new Map<string, number>();
  for (const [accountId, rows] of byAccount) {
    const r = rooms.get(accountId) ?? { room: 0, reason: "Mağaza bulunamadı" };
    approvable.push(...rows.slice(0, r.room));
    const blocked = rows.length - Math.min(rows.length, r.room);
    const reason = r.reason ?? "eBay satış limiti odası yetmedi";
    if (blocked > 0) blockedBy.set(reason, (blockedBy.get(reason) ?? 0) + blocked);
  }

  let approved: PendingRow[] = [];
  for (const part of chunk(approvable, DB_CHUNK)) {
    const res = await prisma.listing.updateMany({
      where: { id: { in: part.map((p) => p.id) }, userId, status: PENDING_STATUS },
      data: { status: "active", publishStage: "pending_publish" },
    });
    // Tamamı güncellendiyse hepsi onaylıdır; kısmi çakışmada (nadir) yalnız hâlâ aktif/pending_publish olanları al
    approved = approved.concat(res.count === part.length ? part : await stillApproved(userId, part));
  }

  await enqueuePublish(userId, approved);
  await writeEvents(userId, "approved", "Satıcı onayladı", approved);

  return {
    approved: approved.length,
    blocked: [...blockedBy].map(([reason, count]) => ({ reason, count })),
  };
}

async function stillApproved(userId: string, rows: readonly PendingRow[]): Promise<PendingRow[]> {
  const ok = await prisma.listing.findMany({
    where: { id: { in: rows.map((r) => r.id) }, userId, status: "active", publishStage: "pending_publish" },
    select: { id: true },
  });
  const okIds = new Set(ok.map((o) => o.id));
  return rows.filter((r) => okIds.has(r.id));
}

/** Onaylananları mevcut yayın hattına atar (poll-product → publish-listing), kademeli gecikmeyle. */
async function enqueuePublish(userId: string, rows: readonly PendingRow[]): Promise<void> {
  const stamp = Date.now();
  const jobs = rows.map((r, i) => ({
    name: "poll-product" as const,
    data: { productId: r.productId },
    opts: { delay: i * STAGGER_MS, jobId: `approve-poll-${userId}-${r.productId}-${stamp}-${i}` },
  }));
  for (const part of chunk(jobs, QUEUE_CHUNK)) {
    await pollProductQueue.addBulk(part);
  }
}

/**
 * Seçili bekleyen ilanları reddeder: "ended" + endedReason "rejected". Kapatılmamış ilanı kalmayan
 * ASIN münhasırlık kuralı gereği otomatik olarak havuza döner (başka mağaza/sonraki çalıştırma alabilir).
 */
export async function rejectListings(userId: string, ids: readonly string[]): Promise<{ rejected: number }> {
  assertBatch(ids);
  const pending = await loadPending(userId, [...new Set(ids)]);
  const now = new Date();
  let rejected: PendingRow[] = [];
  for (const part of chunk(pending, DB_CHUNK)) {
    const res = await prisma.listing.updateMany({
      where: { id: { in: part.map((p) => p.id) }, userId, status: PENDING_STATUS },
      data: { status: "ended", endedReason: "rejected", endedAt: now },
    });
    if (res.count > 0) rejected = rejected.concat(part);
  }
  await writeEvents(userId, "rejected", "Satıcı reddetti", rejected);
  return { rejected: rejected.length };
}
