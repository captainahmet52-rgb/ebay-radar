// Sipariş botu servisi — VDS'te çalışan ayrı Chrome eklentisi bu fonksiyonları
// /api/order-bot/* üzerinden çağırır.
//
// Durumlar (Order.managedStatus):
//   awaiting_admin            → kullanıcı "bot versin" demişse bot kapar
//   bot_placing               → bot Amazon'da siparişi veriyor (cüzdandan provizyon ayrıldı)
//   bot_check                 → bot "Siparişi ver"e bastıktan sonra sonucu okuyamadı ya da
//                               takıldı. ÇİFT ALIM olmasın diye havuza dönmez; bot taraması
//                               Amazon'da bulursa "verildi"ye çevirir, admin de görür.
//   awaiting_tracking_payment → verildi + ödendi; takip no gelince eBay'e yüklenir
//   awaiting_ebay_push / completed
//
// Para: claim'de provizyon düşülür; placed'te gerçek tutarla eşitlenir; failed'da
// (sipariş kesin verilmediyse) tamamı iade edilir. Her hareket ledger'a yazılır.

import { prisma } from "@/lib/prisma";
import { notifyInsufficientBalance } from "@/lib/admin-notify";
import { findCarrier, guessCarrierFromNumber, isPlausibleTrackingNumber } from "@/lib/carriers";
import { pushTrackingToEbay } from "@/lib/ebay/fulfill-order";
import { ORDER_BOT_FEE_USD, reserveFor, roundUsd, settle } from "@/lib/order-bot/pricing";

/** Bot şimdilik yalnız amazon.com (USD) siparişi verir; cüzdan USD. */
const BOT_MARKET = "US";
const CLAIM_SCAN_LIMIT = 20;
/** Bu süreden uzun "bot_placing" kalan sipariş askıda sayılır → bot_check. */
export const BOT_STALE_MS = 45 * 60_000;

export interface BotTask {
  orderId: string;
  asin: string;
  title: string | null;
  market: string;
  maxAmazonTotalUsd: number;
  reservedUsd: number;
  shipTo: {
    name: string;
    line1: string;
    line2: string | null;
    city: string | null;
    state: string | null;
    zip: string;
    country: string | null;
    phone: string | null;
  };
}

/** Askıda kalan bot siparişlerini bot_check'e çeker (para iade EDİLMEZ — belki verildi). */
export async function parkStaleBotOrders(now = new Date()): Promise<number> {
  const res = await prisma.order.updateMany({
    where: { managedStatus: "bot_placing", botClaimedAt: { lt: new Date(now.getTime() - BOT_STALE_MS) } },
    data: { managedStatus: "bot_check", autoOrderError: "Bot 45 dk içinde sonuç bildirmedi — Amazon'da kontrol edilecek" },
  });
  return res.count;
}

/**
 * Sıradaki siparişi kapar ve müşterinin cüzdanından provizyon ayırır.
 * Bakiyesi yetmeyen sipariş "no_balance" işaretlenir (kullanıcı yükleyince tekrar denenir).
 */
export async function claimNextBotOrder(): Promise<BotTask | null> {
  await parkStaleBotOrders();

  const candidates = await prisma.order.findMany({
    where: {
      managedStatus: "awaiting_admin",
      fulfillmentStatus: { notIn: ["cancelled", "fulfilled"] },
      trackingNumber: null,
      amazonOrderId: null,
      OR: [{ autoOrderStatus: null }, { autoOrderStatus: "no_balance" }],
      user: { botAutoOrder: true },
      shipToName: { not: null },
      shipToLine1: { not: null },
      shipToZip: { not: null },
      listing: { product: { amazonMarket: BOT_MARKET } },
    },
    // Hiç denenmemişler önce: bakiyesi yetmeyen eski siparişler kuyruğu tıkamasın
    orderBy: [{ autoOrderStatus: { sort: "asc", nulls: "first" } }, { createdAt: "asc" }],
    take: CLAIM_SCAN_LIMIT,
    select: {
      id: true,
      userId: true,
      autoOrderStatus: true,
      shipToName: true,
      shipToLine1: true,
      shipToLine2: true,
      shipToCity: true,
      shipToState: true,
      shipToZip: true,
      shipToCountry: true,
      shipToPhone: true,
      listing: { select: { product: { select: { asin: true, title: true, amazonPrice: true } } } },
    },
  });

  for (const o of candidates) {
    const product = o.listing.product;
    const reserve = reserveFor(product?.amazonPrice);
    if (!product?.asin || !reserve) {
      // Fiyatı/ASIN'i bilinmeyen sipariş admin'e kalır; bir daha aday olmasın diye işaretlenir
      await prisma.order.updateMany({
        where: { id: o.id, managedStatus: "awaiting_admin" },
        data: { autoOrderStatus: "no_price", autoOrderError: "Bot: ürünün Amazon fiyatı bilinmiyor — elle verilecek" },
      });
      continue;
    }

    const outcome = await prisma.$transaction(async (tx) => {
      const gate = await tx.order.updateMany({
        where: { id: o.id, managedStatus: "awaiting_admin", amazonOrderId: null },
        data: {
          managedStatus: "bot_placing",
          autoOrderStatus: "placing",
          autoOrderError: null,
          botReservedUsd: reserve.reserveUsd,
          botClaimedAt: new Date(),
        },
      });
      if (gate.count === 0) return "taken" as const;
      const paid = await tx.user.updateMany({
        where: { id: o.userId, creditBalanceUsd: { gte: reserve.reserveUsd } },
        data: { creditBalanceUsd: { decrement: reserve.reserveUsd } },
      });
      if (paid.count === 0) throw new Error("INSUFFICIENT_BALANCE");
      await tx.creditTransaction.create({
        data: {
          userId: o.userId,
          amountUsd: -reserve.reserveUsd,
          type: "order_purchase",
          refId: o.id,
          note: "Sipariş botu ön provizyon (Amazon tutarı + $1, artan iade edilir)",
        },
      });
      return "ok" as const;
    }).catch((err: unknown) => {
      if (err instanceof Error && err.message === "INSUFFICIENT_BALANCE") return "no_balance" as const;
      throw err;
    });

    if (outcome === "taken") continue;
    if (outcome === "no_balance") {
      await prisma.order.updateMany({
        where: { id: o.id, managedStatus: "awaiting_admin" },
        data: {
          autoOrderStatus: "no_balance",
          autoOrderError: `Bakiye yetersiz — sipariş için $${reserve.reserveUsd.toFixed(2)} gerekli`,
        },
      });
      if (o.autoOrderStatus !== "no_balance") {
        await notifyInsufficientBalance(o.userId, "sipariş botu").catch(() => {});
      }
      continue;
    }

    return {
      orderId: o.id,
      asin: product.asin,
      title: product.title,
      market: BOT_MARKET,
      maxAmazonTotalUsd: reserve.maxAmazonTotalUsd,
      reservedUsd: reserve.reserveUsd,
      shipTo: {
        name: o.shipToName ?? "",
        line1: o.shipToLine1 ?? "",
        line2: o.shipToLine2,
        city: o.shipToCity,
        state: o.shipToState,
        zip: o.shipToZip ?? "",
        country: o.shipToCountry,
        phone: o.shipToPhone,
      },
    };
  }
  return null;
}

/** Sipariş verildi: provizyonu gerçek tutarla eşitle. bot_check'teki sipariş de kabul edilir. */
export async function markBotOrderPlaced(
  orderId: string,
  amazonOrderId: string,
  amazonTotalUsd: number | null
): Promise<{ ok: boolean; finalChargeUsd?: number }> {
  return prisma.$transaction(async (tx) => {
    const order = await tx.order.findFirst({
      where: { id: orderId, managedStatus: { in: ["bot_placing", "bot_check"] } },
      select: { id: true, userId: true, botReservedUsd: true },
    });
    if (!order) return { ok: false };
    const reserved = order.botReservedUsd ?? 0;
    // Toplam okunamadıysa provizyon olduğu gibi kalır (müşteri azami tutarı ödemiş olur)
    const total = amazonTotalUsd ?? roundUsd(reserved - ORDER_BOT_FEE_USD);
    const { finalChargeUsd, refundUsd } = settle(reserved, total);

    const gate = await tx.order.updateMany({
      where: { id: order.id, managedStatus: { in: ["bot_placing", "bot_check"] } },
      data: {
        managedStatus: "awaiting_tracking_payment",
        autoOrderStatus: "placed",
        autoOrderError: null,
        amazonOrderId,
        autoOrderedAt: new Date(),
        sourceCostUsd: total,
        markupUsd: ORDER_BOT_FEE_USD,
        orderChargePaidAt: new Date(),
      },
    });
    if (gate.count === 0) return { ok: false };

    if (refundUsd !== 0) {
      await tx.user.update({
        where: { id: order.userId },
        data: { creditBalanceUsd: refundUsd > 0 ? { increment: refundUsd } : { decrement: -refundUsd } },
      });
      await tx.creditTransaction.create({
        data: {
          userId: order.userId,
          amountUsd: refundUsd,
          type: refundUsd > 0 ? "refund" : "order_purchase",
          refId: order.id,
          note: refundUsd > 0 ? "Sipariş botu: kullanılmayan provizyon iadesi" : "Sipariş botu: Amazon tutarı farkı",
        },
      });
    }
    return { ok: true, finalChargeUsd };
  });
}

/**
 * Sipariş verilemedi. certain=true: "Siparişi ver"e basılmadı → tam iade, admin havuzuna döner.
 * certain=false: basıldı ama sonuç okunamadı → bot_check (iade YOK, çift alım yok).
 */
export async function markBotOrderFailed(orderId: string, error: string, certain: boolean): Promise<boolean> {
  if (!certain) {
    const res = await prisma.order.updateMany({
      where: { id: orderId, managedStatus: "bot_placing" },
      data: { managedStatus: "bot_check", autoOrderError: `Bot: ${error}`.slice(0, 300) },
    });
    return res.count > 0;
  }
  return prisma.$transaction(async (tx) => {
    const order = await tx.order.findFirst({
      where: { id: orderId, managedStatus: "bot_placing" },
      select: { id: true, userId: true, botReservedUsd: true },
    });
    if (!order) return false;
    const gate = await tx.order.updateMany({
      where: { id: order.id, managedStatus: "bot_placing" },
      data: {
        managedStatus: "awaiting_admin",
        autoOrderStatus: "failed",
        autoOrderError: `Bot: ${error}`.slice(0, 300),
        botReservedUsd: null,
      },
    });
    if (gate.count === 0) return false;
    const refund = order.botReservedUsd ?? 0;
    if (refund > 0) {
      await tx.user.update({ where: { id: order.userId }, data: { creditBalanceUsd: { increment: refund } } });
      await tx.creditTransaction.create({
        data: { userId: order.userId, amountUsd: refund, type: "refund", refId: order.id, note: "Sipariş botu: sipariş verilemedi — iade" },
      });
    }
    return true;
  });
}

/** Bot'un Amazon'dan okuduğu takip no'yu kaydedip eBay'e yükler. */
export async function recordBotTracking(orderId: string, trackingNumber: string, carrierText: string): Promise<void> {
  const number = trackingNumber.replace(/\s+/g, "");
  if (!isPlausibleTrackingNumber(number)) throw new Error("Takip numarası geçersiz görünüyor");
  const carrier = guessCarrierFromNumber(number) ?? findCarrier(carrierText);
  if (!carrier) throw new Error("Kargo firması tanınmadı");

  const gate = await prisma.order.updateMany({
    where: { id: orderId, managedStatus: "awaiting_tracking_payment", trackingNumber: null },
    data: { amazonTrackingNo: number, trackingNumber: number, carrierCode: carrier.key, managedStatus: "awaiting_ebay_push" },
  });
  if (gate.count === 0) throw new Error("Sipariş takip beklemiyor");
  await pushTrackingToEbay(orderId);
}

/** Bot taraması için adaylar: verilmiş (takip bekleyen) + kontrol bekleyen bot siparişleri. */
export async function botScanCandidates() {
  const rows = await prisma.order.findMany({
    where: {
      trackingNumber: null,
      fulfillmentStatus: { notIn: ["cancelled", "fulfilled"] },
      OR: [
        { managedStatus: "awaiting_tracking_payment", amazonOrderId: { not: null } },
        { managedStatus: "bot_check" },
      ],
    },
    orderBy: { createdAt: "desc" },
    take: 300,
    select: {
      id: true,
      createdAt: true,
      amazonOrderId: true,
      managedStatus: true,
      shipToName: true,
      shipToZip: true,
      listing: { select: { product: { select: { asin: true } } } },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    createdAt: r.createdAt,
    amazonOrderId: r.amazonOrderId,
    managedStatus: r.managedStatus,
    asin: r.listing.product?.asin ?? null,
    shipToName: r.shipToName,
    shipToZip: r.shipToZip,
  }));
}
