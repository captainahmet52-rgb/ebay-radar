// Kayıp sipariş avı — Amazon'da verilmiş ama takip numarası 3 günden uzun süredir gelmeyen
// siparişler. "Siparişlerim" listesi yalnız son siparişleri gösterdiği için bunlar gözden
// kaçabilir; eklenti/bot her birinin Amazon SİPARİŞ DETAY sayfasını tek tek açar.
// Hem satıcının kendi eklentisi (kendi hesabı) hem şirket botu (auto order) kullanır.

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { notifyOwner } from "@/lib/ops/notify";
import { notifyUserTelegram } from "@/lib/telegram";

/** Takip bu kadar gecikirse sipariş "kayıp" sayılır. */
export const LOST_AFTER_MS = 3 * 24 * 3600_000;
/** Aynı sipariş en fazla günde bir aranır. */
export const HUNT_EVERY_MS = 20 * 3600_000;
/** Bu kadar denemeden sonra artık aranmaz (insan bakar). */
export const HUNT_MAX_TRIES = 5;
const HUNT_BATCH = 25;

export interface HuntTask {
  orderId: string;
  amazonOrderId: string;
  market: string;
}

function huntWhere(now: Date): Prisma.OrderWhereInput {
  return {
    amazonOrderId: { not: null },
    trackingNumber: null,
    amazonTrackingNo: null, // Amazon kodu geldiyse kargoya çıkmış, kayıp değil
    fulfillmentStatus: { notIn: ["cancelled", "fulfilled"] },
    autoOrderedAt: { lt: new Date(now.getTime() - LOST_AFTER_MS) },
    lostHuntTries: { lt: HUNT_MAX_TRIES },
    OR: [{ lostHuntAt: null }, { lostHuntAt: { lt: new Date(now.getTime() - HUNT_EVERY_MS) } }],
  };
}

/** Şirket botu: bot/Kaptan'ın şirket hesabıyla verdiği siparişler. */
export async function huntTasksForBot(market: string, now = new Date()): Promise<HuntTask[]> {
  const rows = await prisma.order.findMany({
    where: {
      AND: [
        huntWhere(now),
        { placedBy: { in: ["bot", "operator"] } },
        market === "US" ? { OR: [{ botMarket: "US" }, { botMarket: null }] } : { botMarket: market },
      ],
    },
    orderBy: { autoOrderedAt: "asc" },
    take: HUNT_BATCH,
    select: { id: true, amazonOrderId: true, botMarket: true },
  });
  return rows.map((r) => ({ orderId: r.id, amazonOrderId: r.amazonOrderId as string, market: r.botMarket ?? "US" }));
}

/** Satıcı eklentisi: satıcının kendi hesabıyla verdiği siparişler. */
export async function huntTasksForUser(userId: string, now = new Date()): Promise<HuntTask[]> {
  const rows = await prisma.order.findMany({
    where: { AND: [huntWhere(now), { userId }, { OR: [{ placedBy: "seller" }, { placedBy: null, botClaimedAt: null }] }] },
    orderBy: { autoOrderedAt: "asc" },
    take: HUNT_BATCH,
    select: { id: true, amazonOrderId: true, listing: { select: { product: { select: { amazonMarket: true } } } } },
  });
  return rows.map((r) => ({ orderId: r.id, amazonOrderId: r.amazonOrderId as string, market: r.listing.product?.amazonMarket ?? "US" }));
}

export type HuntOutcome = "found" | "no_tracking_yet" | "missing" | "cancelled" | "error";

/** Avın sonucu. Takip bulunduysa numara ayrıca "tracking" işlemiyle gelir; burada yalnız kayıt + uyarı. */
export async function recordHuntResult(
  orderId: string,
  outcome: HuntOutcome,
  scope: { userId?: string },
  detail?: string
): Promise<void> {
  const order = await prisma.order.findFirst({
    where: { id: orderId, ...(scope.userId ? { userId: scope.userId } : {}) },
    select: { id: true, userId: true, ebayOrderId: true, amazonOrderId: true, lostHuntTries: true },
  });
  if (!order) throw new Error("Sipariş bulunamadı");
  await prisma.order.update({
    where: { id: order.id },
    // "error" (arama hatası) deneme hakkını yakmaz; yine de ertesi güne bekler (lostHuntAt)
    data: { lostHuntAt: new Date(), lostHuntResult: outcome, ...(outcome === "error" ? {} : { lostHuntTries: { increment: 1 } }) },
  });
  if (outcome === "found") return;

  const tag = `#${order.ebayOrderId ?? order.id.slice(-6)} (Amazon ${order.amazonOrderId})`;
  const why =
    outcome === "missing"
      ? "Amazon hesabında bu sipariş bulunamadı"
      : outcome === "cancelled"
        ? "Amazon siparişi İPTAL görünüyor"
        : outcome === "no_tracking_yet"
          ? "sipariş var ama 3 gündür kargoya verilmemiş"
          : `arama hatası: ${detail ?? "bilinmiyor"}`;
  const text = `Kayıp sipariş: ${tag} — ${why}. eBay geç gönderim riski, kontrol et.`;
  await notifyOwner("urgent", text, { dedupeKey: `lost.${order.id}.${outcome}`, dedupeMs: 3 * 24 * 3600_000 });
  if (scope.userId) await notifyUserTelegram(order.userId, text).catch(() => false);
}
