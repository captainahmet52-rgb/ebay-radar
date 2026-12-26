// Kaptan Paneli — auto order siparişleri. Kaptan (operatör) bütün auto order'ları görür,
// botun takıldığı siparişi elle verir. Satıcının e-postası / cüzdanı / parası GÖSTERİLMEZ;
// alıcı adresi yalnız elle verilecek (ya da kontrol bekleyen / Kaptan'ın kilitlediği) siparişte döner.

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { convertCurrency, MARKET_CURRENCY } from "@/lib/exchange-rate";
import { decideCharge, needsHighTotalConfirm, ORDER_BOT_FEE_USD } from "@/lib/order-bot/pricing";
import { chargeLate } from "@/lib/order-bot/late-charge";
import { notifyCustomerLowBalance } from "@/lib/customer-notify";
import { BOT_DOMAINS, CHARGE_CLEARED, LIVE_ORDER, markBotOrderPlaced } from "@/lib/order-bot/service";
import { recomputeOrderProfit } from "@/lib/orders/real-profit";
import { notifyOwner } from "@/lib/ops/notify";

export type KaptanFilter = "attention" | "all" | "placed" | "queue";

/** Bot'un veremediği, Kaptan'ın elle alabileceği durumlar. */
const HAND_STATUSES = ["failed", "escalated", "no_price"];
/** Kaptan bir siparişi "Ben veriyorum" diye kilitleyince. */
export const OPERATOR_PLACING = "operator_placing";

const AUTO_ORDER_SCOPE: Prisma.OrderWhereInput = {
  OR: [{ user: { botAutoOrder: true } }, { botClaimedAt: { not: null } }, { placedBy: { in: ["bot", "operator"] } }],
};
const NEEDS_HAND: Prisma.OrderWhereInput = {
  OR: [
    { managedStatus: "awaiting_admin", autoOrderStatus: { in: [...HAND_STATUSES, OPERATOR_PLACING] }, ...LIVE_ORDER },
    { managedStatus: "bot_check", ...LIVE_ORDER },
  ],
};
const QUEUE: Prisma.OrderWhereInput = { managedStatus: { in: ["awaiting_admin", "bot_placing"] }, amazonOrderId: null, ...LIVE_ORDER };

function filterWhere(filter: KaptanFilter): Prisma.OrderWhereInput {
  switch (filter) {
    case "attention":
      return NEEDS_HAND;
    case "placed":
      return { amazonOrderId: { not: null } };
    case "queue":
      return QUEUE;
    default:
      return {};
  }
}

export function kaptanStatus(o: {
  managedStatus: string | null;
  autoOrderStatus: string | null;
  amazonOrderId: string | null;
  trackingNumber: string | null;
  fulfillmentStatus: string;
}): { key: string; label: string; tone: "ok" | "warn" | "bad" | "info" } {
  if (o.fulfillmentStatus === "cancelled") return { key: "cancelled", label: "İptal", tone: "info" };
  if (o.trackingNumber) return { key: "shipped", label: "Kargoda · eBay'e yüklendi", tone: "ok" };
  if (o.amazonOrderId) return { key: "placed", label: "Verildi · takip bekleniyor", tone: "ok" };
  if (o.managedStatus === "bot_placing") return { key: "placing", label: "Bot veriyor…", tone: "info" };
  if (o.managedStatus === "bot_check") return { key: "check", label: "Kontrol gerekli (verildi mi belli değil)", tone: "bad" };
  switch (o.autoOrderStatus) {
    case OPERATOR_PLACING:
      return { key: OPERATOR_PLACING, label: "Kaptan veriyor", tone: "info" };
    case "escalated":
      return { key: "escalated", label: "Fiyat %30+ arttı · elle karar", tone: "bad" };
    case "failed":
      return { key: "failed", label: "Bot veremedi · elle ver", tone: "bad" };
    case "no_price":
      return { key: "no_price", label: "Fiyat bilinmiyor · elle ver", tone: "bad" };
    case "no_balance":
      return { key: "no_balance", label: "Satıcı bakiyesi bekleniyor", tone: "warn" };
    default:
      return { key: "queued", label: "Sırada (bot verecek)", tone: "info" };
  }
}

const MONEY_AMOUNT = /[$£€]\s?\d[\d.,]*/g;
const BALANCE_WORD = /bakiye/i;
export const BALANCE_WAITING_TEXT = "Satıcı bakiyesi bekleniyor";

/** Kaptan para görmez: hata metnindeki tutarlar "…" olur, bakiye geçiyorsa metin tamamen değişir. */
export function sanitizeOperatorError(text: string | null | undefined): string | null {
  if (!text) return null;
  if (BALANCE_WORD.test(text)) return BALANCE_WAITING_TEXT;
  return text.replace(MONEY_AMOUNT, "…");
}

/** Kilit durumu: e-posta/kimlik DÖNMEZ, yalnız "ben miyim, başkası mı". */
export function lockFlags(statusKey: string, placedByUserId: string | null, viewerId: string) {
  const locked = statusKey === OPERATOR_PLACING;
  const mine = locked && placedByUserId === viewerId;
  return { lockedByMe: mine, lockedByOther: locked && !mine };
}

export async function listKaptanOrders(filter: KaptanFilter, viewerId: string) {
  const rows = await prisma.order.findMany({
    where: { AND: [AUTO_ORDER_SCOPE, filterWhere(filter)] },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: {
      id: true,
      ebayOrderId: true,
      createdAt: true,
      managedStatus: true,
      autoOrderStatus: true,
      autoOrderError: true,
      amazonOrderId: true,
      autoOrderedAt: true,
      trackingNumber: true,
      fulfillmentStatus: true,
      placedBy: true,
      placedByUserId: true,
      botMarket: true,
      botTotalLocal: true,
      botReservedUsd: true,
      botZipUsed: true,
      lostHuntResult: true,
      shipToName: true,
      shipToLine1: true,
      shipToLine2: true,
      shipToCity: true,
      shipToState: true,
      shipToZip: true,
      shipToCountry: true,
      shipToPhone: true,
      listing: { select: { product: { select: { asin: true, title: true, imageUrl: true, amazonMarket: true, amazonPrice: true } } } },
    },
  });
  return rows.map((o) => {
    const p = o.listing.product;
    const market = o.botMarket ?? p?.amazonMarket ?? "US";
    const status = kaptanStatus(o);
    const actionable = ["failed", "escalated", "no_price", "check"].includes(status.key);
    const locks = lockFlags(status.key, o.placedByUserId, viewerId);
    return {
      id: o.id,
      ebayOrderId: o.ebayOrderId,
      createdAt: o.createdAt,
      status,
      error: sanitizeOperatorError(o.autoOrderError),
      market,
      currency: MARKET_CURRENCY[market] ?? "USD",
      asin: p?.asin ?? null,
      title: p?.title ?? null,
      imageUrl: p?.imageUrl ?? null,
      knownPrice: p?.amazonPrice ?? null,
      amazonUrl: p?.asin ? `${BOT_DOMAINS[market] ?? BOT_DOMAINS.US}/dp/${p.asin}` : null,
      amazonOrderId: o.amazonOrderId,
      amazonTotal: o.botTotalLocal,
      placedBy: o.placedBy,
      placedAt: o.autoOrderedAt,
      zipUsed: o.botZipUsed,
      trackingNumber: o.trackingNumber,
      lostHunt: o.lostHuntResult,
      ...locks,
      // Kontrol bekleyen ama ücreti hiç çekilmemiş sipariş: "verilmiş" denirse toplam gerekir
      needsTotal: status.key === "check" && o.botReservedUsd === null,
      shipTo:
        actionable || locks.lockedByMe
          ? {
              name: o.shipToName,
              line1: o.shipToLine1,
              line2: o.shipToLine2,
              city: o.shipToCity,
              state: o.shipToState,
              zip: o.shipToZip,
              country: o.shipToCountry,
              phone: o.shipToPhone,
            }
          : null,
    };
  });
}

export async function kaptanCounts() {
  const [attention, queue, placedToday, placing] = await Promise.all([
    prisma.order.count({ where: { AND: [AUTO_ORDER_SCOPE, NEEDS_HAND] } }),
    prisma.order.count({ where: { AND: [AUTO_ORDER_SCOPE, { managedStatus: "awaiting_admin", amazonOrderId: null, ...LIVE_ORDER }] } }),
    prisma.order.count({ where: { AND: [AUTO_ORDER_SCOPE, { autoOrderedAt: { gte: new Date(Date.now() - 24 * 3600_000) } }] } }),
    prisma.order.count({ where: { managedStatus: "bot_placing" } }),
  ]);
  return { attention, queue, placedToday, placing };
}

/** Elle bakılacak siparişlerin yalnız yaşı (Görevler: 24 saati geçen sipariş ölçümü). Para/alıcı bilgisi yok. */
export async function attentionOrderAges(take = 500): Promise<{ id: string; createdAt: Date }[]> {
  return prisma.order.findMany({
    where: { AND: [AUTO_ORDER_SCOPE, NEEDS_HAND] },
    orderBy: { createdAt: "asc" },
    take,
    select: { id: true, createdAt: true },
  });
}

export class KaptanError extends Error {
  constructor(
    message: string,
    readonly status = 400,
    readonly code?: string
  ) {
    super(message);
  }
}

/** Elle verilebilecek (kilitlenebilir) sipariş: bot veremedi, kimse almadı, iptal/takip yok. */
function claimableWhere(orderId: string): Prisma.OrderWhereInput {
  return {
    AND: [
      { id: orderId, managedStatus: "awaiting_admin", amazonOrderId: null, autoOrderStatus: { in: HAND_STATUSES }, ...LIVE_ORDER },
      AUTO_ORDER_SCOPE,
    ],
  };
}

/** "Ben veriyorum": siparişi bu Kaptan'a kilitler (iki Kaptan aynı siparişi iki kez vermesin, bot da dokunmasın). */
export async function claimForOperator(orderId: string, opUserId: string): Promise<void> {
  const r = await prisma.order.updateMany({
    where: claimableWhere(orderId),
    data: { autoOrderStatus: OPERATOR_PLACING, placedByUserId: opUserId },
  });
  if (r.count === 0) throw new KaptanError("Sipariş alınamadı — başka Kaptan almış ya da durumu değişmiş (sayfayı yenile)", 409);
}

/** "Vazgeç": kilidi yalnız kilitleyen Kaptan (ya da admin) açar; sipariş "bot veremedi" durumuna döner. */
export async function releaseOperatorClaim(orderId: string, userId: string, isAdmin: boolean): Promise<void> {
  const r = await prisma.order.updateMany({
    where: {
      id: orderId,
      managedStatus: "awaiting_admin",
      amazonOrderId: null,
      autoOrderStatus: OPERATOR_PLACING,
      ...(isAdmin ? {} : { placedByUserId: userId }),
    },
    data: { autoOrderStatus: "failed", placedByUserId: null },
  });
  if (r.count === 0) throw new KaptanError("Bu siparişin kilidini sen açamazsın ya da kilit yok", 409);
}

/**
 * Bot tekrar denesin (ör. stok/posta kodu düzeldi): Kaptan'daki siparişi bot kuyruğuna geri koyar.
 * "operator_placing" siparişe dokunmaz (başka Kaptan veriyor). Order'da updatedAt yok → süre
 * aşımı yok; kilit "Vazgeç" ile (ya da admin) açılır.
 */
export async function retryWithBot(orderId: string): Promise<void> {
  // Bot yalnız kontrolü bitmiş ("verified") siparişi alır; kontrolü bitmemişi kuyruğa koymak işe yaramaz
  const r = await prisma.order.updateMany({
    where: { id: orderId, managedStatus: "awaiting_admin", amazonOrderId: null, autoOrderStatus: { in: HAND_STATUSES }, ...LIVE_ORDER, fulfillmentStatus: "verified" },
    data: { autoOrderStatus: null, autoOrderError: null },
  });
  if (r.count > 0) return;
  const o = await prisma.order.findFirst({ where: { id: orderId }, select: { fulfillmentStatus: true } });
  if (o?.fulfillmentStatus === "pending") {
    throw new KaptanError("Sipariş henüz kontrol edilmedi (Amazon sayfası okunamadı) — bot alamaz. Amazon'da kontrol edip elle ver", 409);
  }
  throw new KaptanError("Sipariş tekrar denenebilir durumda değil", 409);
}

export const HIGH_TOTAL_MESSAGE = "Toplam beklenenin 2 katından fazla — doğru mu? Para birimini kontrol et.";

/** Kaptan siparişi şirket hesabıyla ELLE verdi: tutar kurala göre satıcının cüzdanından çekilir. */
export async function operatorPlaceOrder(
  orderId: string,
  operatorUserId: string,
  amazonOrderId: string,
  totalLocal: number,
  confirmHigh = false
): Promise<{ chargedUsd: number | null; absorbedUsd: number }> {
  // Yalnız "Ben veriyorum" diyen Kaptan verebilir
  const mine: Prisma.OrderWhereInput = {
    id: orderId,
    managedStatus: "awaiting_admin",
    amazonOrderId: null,
    autoOrderStatus: OPERATOR_PLACING,
    placedByUserId: operatorUserId,
    ...LIVE_ORDER,
  };
  const order = await prisma.order.findFirst({
    where: { AND: [mine, AUTO_ORDER_SCOPE] },
    select: {
      id: true,
      userId: true,
      ebayOrderId: true,
      listing: { select: { product: { select: { amazonMarket: true, amazonPrice: true, lastScrapedAt: true } } } },
    },
  });
  if (!order) throw new KaptanError("Önce \"Ben veriyorum\"a bas (sipariş sende değil ya da durumu değişti — sayfayı yenile)", 409);
  const p = order.listing.product;
  const market = p?.amazonMarket ?? "US";
  const currency = MARKET_CURRENCY[market] ?? "USD";
  const perUnit = currency === "USD" ? 1 : await convertCurrency(1, currency, "USD");
  // Fiyat bilinmiyorsa sınır = ödenen tutar (fark yok, müşteri gerçek tutarı öder)
  const decision = decideCharge(
    { totalLocal, knownPriceLocal: p?.amazonPrice ?? totalLocal, lastCheckedAt: p?.lastScrapedAt ?? null, usdPerLocal: perUnit },
    { allowOverCap: true }
  );
  if (decision.action !== "charge") throw new KaptanError("Tutar hesaplanamadı");
  if (!confirmHigh && needsHighTotalConfirm(totalLocal, decision.limitLocal)) {
    throw new KaptanError(HIGH_TOTAL_MESSAGE, 409, "HIGH_TOTAL");
  }
  const tag = `#${order.ebayOrderId ?? order.id.slice(-6)}`;

  const outcome = await prisma.$transaction(async (tx) => {
    const gate = await tx.order.updateMany({
      where: mine,
      data: {
        managedStatus: "awaiting_tracking_payment",
        autoOrderStatus: "placed",
        autoOrderError: null,
        amazonOrderId,
        autoOrderedAt: new Date(),
        placedBy: "operator",
        placedByUserId: operatorUserId,
        botMarket: market,
        botCurrency: currency,
        botTotalLocal: totalLocal,
        sourceCostUsd: decision.totalUsd,
        markupUsd: ORDER_BOT_FEE_USD,
        botAbsorbedUsd: decision.absorbedUsd || null,
      },
    });
    if (gate.count === 0) throw new KaptanError("Sipariş az önce değişti, sayfayı yenile", 409);
    const res = await chargeLate(tx, {
      orderId: order.id,
      userId: order.userId,
      chargeUsd: decision.chargeUsd,
      note: "Auto order (Kaptan elle verdi): Amazon tutarı + $1",
    });
    if (res === "due") {
      await tx.order.update({ where: { id: order.id }, data: { autoOrderError: "Ücret çekilemedi: satıcı bakiyesi yetersiz — bakiye yüklenince otomatik çekilecek" } });
    }
    return res;
  });
  const charged = outcome !== "due";
  await recomputeOrderProfit(order.id).catch(() => console.error("[kaptan] kâr hesaplanamadı", order.id));

  if (!charged) {
    await notifyCustomerLowBalance(order.userId, "sipariş ücretinin tahsili", decision.chargeUsd).catch(() => {});
    await notifyOwner(
      "urgent",
      `${tag} Kaptan tarafından verildi ama satıcının bakiyesi yetmedi — $${decision.chargeUsd.toFixed(2)} tahsile bekliyor (bakiye yüklenince otomatik çekilir).`
    );
  } else {
    await notifyOwner(
      "info",
      `Kaptan siparişi elle verdi: ${tag} · ${amazonOrderId} · müşteriden $${decision.chargeUsd.toFixed(2)}${decision.absorbedUsd > 0 ? ` · farkı Lean ödedi $${decision.absorbedUsd.toFixed(2)}` : ""}`
    );
  }
  return { chargedUsd: charged ? decision.chargeUsd : null, absorbedUsd: decision.absorbedUsd };
}

/**
 * "Kontrol gerekli" sipariş: Kaptan Amazon'a baktı → verilmiş (no ile) ya da verilmemiş.
 * Verilmiş + ücreti hiç çekilmemişse ödeme sayfası toplamı (totalLocal) gerekir → NEED_TOTAL.
 */
export async function resolveBotCheck(orderId: string, placed: boolean, amazonOrderId?: string, totalLocal?: number): Promise<void> {
  if (placed) {
    if (!amazonOrderId) throw new KaptanError("Amazon sipariş numarasını gir");
    const o = await prisma.order.findFirst({ where: { id: orderId, managedStatus: "bot_check" }, select: { botReservedUsd: true } });
    if (!o) throw new KaptanError("Sipariş kontrol bekler durumda değil", 409);
    if (o.botReservedUsd === null && !(totalLocal && totalLocal > 0)) {
      throw new KaptanError("Bu siparişin ücreti çekilmemişti — ödeme sayfasındaki toplamı gir", 400, "NEED_TOTAL");
    }
    const r = await markBotOrderPlaced(orderId, amazonOrderId, null, { totalLocal: totalLocal ?? null });
    if (!r.ok) throw new KaptanError("Sipariş kontrol bekler durumda değil", 409);
    return;
  }
  const ok = await prisma.$transaction(async (tx) => {
    const o = await tx.order.findFirst({ where: { id: orderId, managedStatus: "bot_check" }, select: { id: true, userId: true, botReservedUsd: true } });
    if (!o) return false;
    // Kapıya okunan botReservedUsd de girer: arada durum/ücret değiştiyse iade etme
    const gate = await tx.order.updateMany({
      where: { id: o.id, managedStatus: "bot_check", botReservedUsd: o.botReservedUsd },
      data: {
        managedStatus: "awaiting_admin",
        autoOrderStatus: "failed",
        autoOrderError: "Kaptan: Amazon'da verilmemiş — elle ver ya da bot tekrar denesin",
        ...CHARGE_CLEARED,
      },
    });
    if (gate.count === 0) return false;
    const refund = o.botReservedUsd ?? 0;
    if (refund > 0) {
      await tx.user.update({ where: { id: o.userId }, data: { creditBalanceUsd: { increment: refund } } });
      await tx.creditTransaction.create({
        data: { userId: o.userId, amountUsd: refund, type: "refund", refId: o.id, note: "Auto order: sipariş verilmemiş çıktı — iade" },
      });
    }
    return true;
  });
  if (!ok) throw new KaptanError("Sipariş kontrol bekler durumda değil", 409);
}

/** Bu ay (UTC) stok kontrol hatası yüzünden Lean'in ödediği fark (yalnız admin görür). */
export async function absorbedThisMonth(now = new Date()) {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const agg = await prisma.order.aggregate({
    where: { botAbsorbedUsd: { gt: 0 }, autoOrderedAt: { gte: start } },
    _sum: { botAbsorbedUsd: true },
    _count: { _all: true },
  });
  return { sinceIso: start.toISOString(), totalUsd: Math.round((agg._sum.botAbsorbedUsd ?? 0) * 100) / 100, orders: agg._count._all };
}

/** Verilmiş ama bakiye yetmediği için tahsil edilemeyen tutarlar (yalnız admin görür). */
export async function chargeDueSummary() {
  const agg = await prisma.order.aggregate({
    where: { botChargeDueUsd: { gt: 0 } },
    _sum: { botChargeDueUsd: true },
    _count: { _all: true },
  });
  return { totalUsd: Math.round((agg._sum.botChargeDueUsd ?? 0) * 100) / 100, orders: agg._count._all };
}
