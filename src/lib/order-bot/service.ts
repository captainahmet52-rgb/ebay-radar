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
// Para (v2 — "önce gör, sonra çek"): claim'de para ÇEKİLMEZ (yalnız bakiye ön kontrolü).
// Bot ödeme sayfasında gerçek toplamı görünce chargeBotOrder çağrılır → kural (pricing.decideCharge)
// → para o an çekilir → bot "Siparişi ver"e basar. Verilemezse (kesin) çekilen tutar iade edilir.
// Her hareket ledger'a yazılır. Bot US (amazon.com) + UK (amazon.co.uk) siparişi verir.

import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { notifyInsufficientBalance } from "@/lib/admin-notify";
import { notifyCustomerLowBalance } from "@/lib/customer-notify";
import { findCarrier, guessCarrierFromNumber, isPlausibleTrackingNumber } from "@/lib/carriers";
import { pushTrackingToEbay } from "@/lib/ebay/fulfill-order";
import { convertCurrency, MARKET_CURRENCY } from "@/lib/exchange-rate";
import { decideCharge, limitForPrice, type LateChargePlan, ORDER_BOT_FEE_USD, planLateCharge, roundUsd, settle } from "@/lib/order-bot/pricing";
import { chargeLate, type LateChargeOutcome } from "@/lib/order-bot/late-charge";
import { getZipList } from "@/lib/ops/settings";
import { notifyOrderProblem, notifyOwner } from "@/lib/ops/notify";

/** Botun sipariş verdiği Amazon siteleri; cüzdan USD (UK tutarı kurla çevrilir). */
export const BOT_MARKETS = ["US", "UK"] as const;
export const BOT_DOMAINS: Record<string, string> = { US: "https://www.amazon.com", UK: "https://www.amazon.co.uk" };
const CLAIM_SCAN_LIMIT = 20;

/** Ücret iade edilince siparişten silinecek ücret alanları (sipariş "hiç çekilmemiş" haline döner). */
export const CHARGE_CLEARED = {
  botReservedUsd: null,
  botAbsorbedUsd: null,
  botChargeDueUsd: null,
  sourceCostUsd: null,
  markupUsd: null,
  botTotalLocal: null,
} as const;

/** İptal edilmiş / tamamlanmış / takibi gelmiş sipariş için bot da Kaptan da para çekmez, sipariş vermez. */
export const LIVE_ORDER: Prisma.OrderWhereInput = {
  fulfillmentStatus: { notIn: ["cancelled", "fulfilled"] },
  trackingNumber: null,
};

async function usdPerUnit(market: string): Promise<number> {
  const cur = MARKET_CURRENCY[market] ?? "USD";
  return cur === "USD" ? 1 : convertCurrency(1, cur, "USD");
}

const shortId = (id: string) => id.slice(-6);
/** Bu süreden uzun "bot_placing" kalan sipariş askıda sayılır → bot_check. */
export const BOT_STALE_MS = 45 * 60_000;

export interface BotTask {
  orderId: string;
  asin: string;
  title: string | null;
  market: string;
  /** Amazon sitesi (https://www.amazon.com | https://www.amazon.co.uk) */
  domain: string;
  currency: string;
  /** Bilgi amaçlı: bu tutarın altı otomatik geçer (sitenin para birimi) */
  limitLocal: number;
  /** Ürün stokta görünmezse sırayla denenecek teslimat posta kodları */
  zips: string[];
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
  const stale = await prisma.order.findMany({
    where: { managedStatus: "bot_placing", botClaimedAt: { lt: new Date(now.getTime() - BOT_STALE_MS) } },
    select: { id: true, ebayOrderId: true },
    take: 50,
  });
  if (!stale.length) return 0;
  const res = await prisma.order.updateMany({
    where: { id: { in: stale.map((o) => o.id) }, managedStatus: "bot_placing" },
    data: { managedStatus: "bot_check", autoOrderError: "Bot 45 dk içinde sonuç bildirmedi — Amazon'da kontrol edilecek" },
  });
  const list = stale.map((o) => `#${o.ebayOrderId ?? shortId(o.id)}`).join(", ");
  await notifyOrderProblem(
    `Bot ${res.count} siparişte 45 dk sonuç bildirmedi (verildi mi belli değil): ${list}`,
    `Kontrol gerekiyor: bot ${res.count} siparişte takıldı, verilip verilmediği belli değil → Kaptan Paneli › Siparişler: ${list}`
  );
  return res.count;
}

/**
 * Sıradaki siparişi kapar. PARA ÇEKİLMEZ — yalnız bakiyenin tahmini tutara yetip yetmediğine
 * bakılır (yetmiyorsa "no_balance", kullanıcı yükleyince tekrar denenir). Para, bot ödeme
 * sayfasında gerçek toplamı görünce chargeBotOrder'da çekilir.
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
      listing: { product: { amazonMarket: { in: [...BOT_MARKETS] } } },
    },
    // Hiç denenmemişler önce: bakiyesi yetmeyen eski siparişler kuyruğu tıkamasın
    orderBy: [{ autoOrderStatus: { sort: "asc", nulls: "first" } }, { createdAt: "asc" }],
    take: CLAIM_SCAN_LIMIT,
    select: {
      id: true,
      userId: true,
      ebayOrderId: true,
      autoOrderStatus: true,
      shipToName: true,
      shipToLine1: true,
      shipToLine2: true,
      shipToCity: true,
      shipToState: true,
      shipToZip: true,
      shipToCountry: true,
      shipToPhone: true,
      user: { select: { creditBalanceUsd: true } },
      listing: { select: { product: { select: { asin: true, title: true, amazonPrice: true, amazonMarket: true } } } },
    },
  });

  for (const o of candidates) {
    const product = o.listing.product;
    const market = product?.amazonMarket ?? "US";
    if (!product?.asin || !product.amazonPrice || product.amazonPrice <= 0) {
      // Fiyatı/ASIN'i bilinmeyen sipariş Kaptan'a kalır; bir daha aday olmasın diye işaretlenir
      await prisma.order.updateMany({
        where: { id: o.id, managedStatus: "awaiting_admin" },
        data: { autoOrderStatus: "no_price", autoOrderError: "Bot: ürünün Amazon fiyatı bilinmiyor — elle verilecek" },
      });
      await notifyOrderProblem(
        `Sipariş #${o.ebayOrderId ?? shortId(o.id)}: ürünün Amazon fiyatı bilinmiyor, bot veremedi → Kaptan'a düştü`,
        `Yeni iş: #${o.ebayOrderId ?? shortId(o.id)} — ürünün fiyatı bilinmiyor, siparişi elle ver.`,
        { dedupeKey: `noprice.${o.id}` }
      );
      continue;
    }

    // Bakiye ön kontrolü (tahmini azami tutar + hizmet bedeli, USD)
    const perUnit = await usdPerUnit(market);
    const limitLocal = limitForPrice(product.amazonPrice);
    const estimateUsd = roundUsd(limitLocal * perUnit + ORDER_BOT_FEE_USD);
    if ((o.user.creditBalanceUsd ?? 0) < estimateUsd) {
      await prisma.order.updateMany({
        where: { id: o.id, managedStatus: "awaiting_admin" },
        data: { autoOrderStatus: "no_balance", autoOrderError: `Bakiye yetersiz — sipariş için yaklaşık $${estimateUsd.toFixed(2)} gerekli` },
      });
      if (o.autoOrderStatus !== "no_balance") {
        await notifyInsufficientBalance(o.userId, "sipariş botu").catch(() => {});
        await notifyCustomerLowBalance(o.userId, "otomatik sipariş verme", estimateUsd).catch(() => {});
        await notifyOwner("urgent", `Bakiye bitti: #${o.ebayOrderId ?? shortId(o.id)} siparişi bekliyor (gereken ~$${estimateUsd.toFixed(2)}).`, {
          dedupeKey: `nobal.${o.userId}`,
        });
      }
      continue;
    }

    const gate = await prisma.order.updateMany({
      where: { id: o.id, managedStatus: "awaiting_admin", amazonOrderId: null },
      data: {
        managedStatus: "bot_placing",
        autoOrderStatus: "placing",
        autoOrderError: null,
        botReservedUsd: null,
        botAbsorbedUsd: null,
        botTotalLocal: null,
        botMarket: market,
        botCurrency: MARKET_CURRENCY[market] ?? "USD",
        botClaimedAt: new Date(),
      },
    });
    if (gate.count === 0) continue; // başka tur kaptı

    return {
      orderId: o.id,
      asin: product.asin,
      title: product.title,
      market,
      domain: BOT_DOMAINS[market] ?? BOT_DOMAINS.US,
      currency: MARKET_CURRENCY[market] ?? "USD",
      limitLocal,
      zips: await getZipList(market),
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

export type ChargeResult =
  | { allow: true; chargeUsd: number; absorbedUsd: number; rule: string }
  | { allow: false; reason: string };

/** Ücret çekilemeyecek (iptal/takip) bot siparişini bot_placing'den çıkarır; para çekilmemişti. */
async function releaseDeadBotOrder(orderId: string): Promise<void> {
  await prisma.order.updateMany({
    where: {
      id: orderId,
      managedStatus: "bot_placing",
      botReservedUsd: null,
      OR: [{ fulfillmentStatus: { in: ["cancelled", "fulfilled"] } }, { trackingNumber: { not: null } }],
    },
    data: { managedStatus: "awaiting_admin", autoOrderStatus: "failed", autoOrderError: "Bot: sipariş iptal edilmiş ya da tamamlanmış — verilmedi" },
  });
}

/** Tek transaction: atomik bakiye düşümü + siparişe kayıt + ledger. Bakiye yetmezse false. */
async function debitForBot(
  orderId: string,
  userId: string,
  decision: Extract<ReturnType<typeof decideCharge>, { action: "charge" }>,
  totalLocal: number,
  zipUsed: string | null
): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const debit = await tx.user.updateMany({
      where: { id: userId, creditBalanceUsd: { gte: decision.chargeUsd } },
      data: { creditBalanceUsd: { decrement: decision.chargeUsd } },
    });
    if (debit.count === 0) return false;
    const gate = await tx.order.updateMany({
      where: { id: orderId, managedStatus: "bot_placing", botReservedUsd: null, ...LIVE_ORDER },
      data: {
        botReservedUsd: decision.chargeUsd,
        botAbsorbedUsd: decision.absorbedUsd || null,
        botTotalLocal: totalLocal,
        botZipUsed: zipUsed,
        sourceCostUsd: decision.totalUsd,
        markupUsd: ORDER_BOT_FEE_USD,
      },
    });
    if (gate.count === 0) throw new Error("ORDER_CHANGED");
    await tx.creditTransaction.create({
      data: {
        userId,
        amountUsd: -decision.chargeUsd,
        type: "order_purchase",
        refId: orderId,
        note:
          decision.rule === "stale_check_we_pay"
            ? "Auto order: Amazon tutarı (fiyat artışı farkı Lean'den) + $1"
            : "Auto order: Amazon tutarı + $1",
      },
    });
    return true;
  });
}

/**
 * Bot ödeme sayfasında: gerçek toplamı bildirir → kural → para çekilir → izin.
 * İzin yoksa sipariş Kaptan'a döner (awaiting_admin, kesin VERİLMEDİ).
 */
export async function chargeBotOrder(orderId: string, totalLocal: number, zipUsed: string | null): Promise<ChargeResult> {
  const order = await prisma.order.findFirst({
    where: { id: orderId, managedStatus: "bot_placing", botReservedUsd: null, ...LIVE_ORDER },
    select: {
      id: true,
      userId: true,
      ebayOrderId: true,
      botMarket: true,
      listing: { select: { product: { select: { amazonPrice: true, lastScrapedAt: true, title: true } } } },
    },
  });
  if (!order) {
    await releaseDeadBotOrder(orderId);
    return { allow: false, reason: "Sipariş bot tarafından verilmiyor, iptal edilmiş ya da ücret zaten çekildi" };
  }
  const market = order.botMarket ?? "US";
  const product = order.listing.product;
  const tag = `#${order.ebayOrderId ?? shortId(order.id)}`;

  const backToKaptan = async (status: string, reason: string, ownerText: string, opText: string) => {
    await prisma.order.updateMany({
      where: { id: order.id, managedStatus: "bot_placing" },
      data: { managedStatus: "awaiting_admin", autoOrderStatus: status, autoOrderError: `Bot: ${reason}`.slice(0, 300), botZipUsed: zipUsed, botTotalLocal: totalLocal },
    });
    await notifyOrderProblem(ownerText, opText);
    return { allow: false as const, reason };
  };

  if (!product?.amazonPrice) {
    return backToKaptan("no_price", "ürünün bilinen fiyatı yok", `${tag}: fiyat bilinmiyor, bot vermedi → Kaptan`, `Yeni iş: ${tag} — fiyat bilinmiyor, elle ver.`);
  }
  const perUnit = await usdPerUnit(market);
  const decision = decideCharge({
    totalLocal,
    knownPriceLocal: product.amazonPrice,
    lastCheckedAt: product.lastScrapedAt,
    usdPerLocal: perUnit,
  });

  if (decision.action === "escalate") {
    return backToKaptan(
      "escalated",
      decision.reason,
      `${tag}: ${decision.reason} (sınır ${decision.limitLocal.toFixed(2)}, ödeme sayfası ${totalLocal.toFixed(2)} ${MARKET_CURRENCY[market] ?? "USD"}). Bot vermedi → Kaptan.`,
      `Yeni iş: ${tag} — Amazon fiyatı çok artmış, bot vermedi. Kaptan Paneli › Siparişler'den bak.`
    );
  }

  let paid: boolean;
  try {
    paid = await debitForBot(order.id, order.userId, decision, totalLocal, zipUsed);
  } catch (err) {
    // Sipariş bu arada iptal/değişti: para çekilmedi (transaction geri alındı), bot basmaz
    if (err instanceof Error && err.message === "ORDER_CHANGED") return { allow: false, reason: "Sipariş az önce değişti ya da iptal edildi" };
    throw err;
  }

  if (!paid) {
    await prisma.order.updateMany({
      where: { id: order.id, managedStatus: "bot_placing" },
      data: { managedStatus: "awaiting_admin", autoOrderStatus: "no_balance", autoOrderError: `Bakiye yetersiz — $${decision.chargeUsd.toFixed(2)} gerekli` },
    });
    await notifyInsufficientBalance(order.userId, "sipariş botu").catch(() => {});
    await notifyCustomerLowBalance(order.userId, "otomatik sipariş verme", decision.chargeUsd).catch(() => {});
    await notifyOwner("urgent", `Bakiye bitti: ${tag} ödeme anında yetmedi ($${decision.chargeUsd.toFixed(2)} gerekli).`, { dedupeKey: `nobal.${order.userId}` });
    return { allow: false, reason: "Bakiye yetersiz" };
  }

  if (decision.absorbedUsd > 0) {
    await notifyOwner(
      "info",
      `Stok kontrol hatası farkı: ${tag} — ürüne 24 saatten uzun bakılmamış, fiyat artmış. Farkı Lean ödedi: $${decision.absorbedUsd.toFixed(2)}.`
    );
  }
  return { allow: true, chargeUsd: decision.chargeUsd, absorbedUsd: decision.absorbedUsd, rule: decision.rule };
}

/** Ücreti hiç çekilmemiş siparişin (bot_check kurtarma / Kaptan) tahsilat planı; uygun sipariş yoksa null. */
async function planUnchargedOrder(orderId: string, totalLocal: number | null): Promise<LateChargePlan | null> {
  const o = await prisma.order.findFirst({
    where: { id: orderId, managedStatus: { in: ["bot_placing", "bot_check"] }, botReservedUsd: null },
    select: { botMarket: true, listing: { select: { product: { select: { amazonPrice: true, lastScrapedAt: true, amazonMarket: true } } } } },
  });
  if (!o) return null;
  const p = o.listing.product;
  const market = o.botMarket ?? p?.amazonMarket ?? "US";
  return planLateCharge({
    totalLocal,
    knownPriceLocal: p?.amazonPrice,
    lastCheckedAt: p?.lastScrapedAt ?? null,
    usdPerLocal: await usdPerUnit(market),
  });
}

function unchargedAlert(tag: string, plan: LateChargePlan | null, outcome: LateChargeOutcome | null, chargeUsd: number): string {
  const head = `#${tag} siparişi Amazon'da verildi ama müşteriden ücret çekilmemişti`;
  if (plan?.kind !== "charge" || !outcome || outcome === "skipped") {
    return `${head}; fiyat bilinmediği için tutar belirlenemedi — admin panelinden elle tahsil et.`;
  }
  const basis = plan.basis === "limit" ? "sınır tutarı (gerçek toplam bilinmiyor)" : "ödeme toplamı";
  if (outcome === "paid") return `${head} → şimdi çekildi: $${chargeUsd.toFixed(2)} (${basis}). Gerçek toplamı kontrol et.`;
  return `${head}; satıcı bakiyesi yetmedi → $${chargeUsd.toFixed(2)} tahsile bekliyor (${basis}), bakiye yüklenince otomatik çekilecek.`;
}

/**
 * Sipariş verildi. v2'de para chargeBotOrder'da çekildi; burada yalnız durum ilerler.
 * Ücreti hiç çekilmemiş sipariş (bot taraması kurtarması / Kaptan "verilmiş" dedi) burada tahsil edilir:
 * toplam biliniyorsa (opts.totalLocal) o, bilinmiyorsa SINIR tutarı; yetmezse botChargeDueUsd.
 * Eski akıştan kalan (provizyonlu) siparişler için eşitleme korunur.
 */
export async function markBotOrderPlaced(
  orderId: string,
  amazonOrderId: string,
  amazonTotalUsd: number | null,
  opts: { totalLocal?: number | null } = {}
): Promise<{ ok: boolean; finalChargeUsd?: number }> {
  const plan = await planUnchargedOrder(orderId, opts.totalLocal ?? null);
  const result = await prisma.$transaction(async (tx) => {
    const order = await tx.order.findFirst({
      where: { id: orderId, managedStatus: { in: ["bot_placing", "bot_check"] } },
      select: { id: true, userId: true, ebayOrderId: true, botReservedUsd: true, botTotalLocal: true, sourceCostUsd: true },
    });
    if (!order) return { ok: false as const };
    const tag = order.ebayOrderId ?? shortId(order.id);
    const reserved = order.botReservedUsd ?? 0;
    const uncharged = order.botReservedUsd === null;
    const charge = uncharged && plan?.kind === "charge" ? plan : null;
    const legacy = !uncharged && order.botTotalLocal === null;

    const gate = await tx.order.updateMany({
      where: { id: order.id, managedStatus: { in: ["bot_placing", "bot_check"] }, botReservedUsd: order.botReservedUsd },
      data: {
        managedStatus: "awaiting_tracking_payment",
        autoOrderStatus: "placed",
        autoOrderError: uncharged && !charge ? "Uyarı: sipariş verildi ama ücret çekilmemişti — admin kontrol etsin" : null,
        amazonOrderId,
        autoOrderedAt: new Date(),
        ...(uncharged ? {} : { orderChargePaidAt: new Date() }),
        placedBy: "bot",
        ...(legacy ? { sourceCostUsd: amazonTotalUsd ?? roundUsd(reserved - ORDER_BOT_FEE_USD), markupUsd: ORDER_BOT_FEE_USD } : {}),
        ...(charge
          ? {
              sourceCostUsd: charge.totalUsd,
              markupUsd: ORDER_BOT_FEE_USD,
              botAbsorbedUsd: charge.absorbedUsd || null,
              ...(charge.basis === "total" ? { botTotalLocal: opts.totalLocal ?? null } : {}),
            }
          : {}),
      },
    });
    if (gate.count === 0) return { ok: false as const };

    if (uncharged) {
      const outcome = charge
        ? await chargeLate(tx, { orderId: order.id, userId: order.userId, chargeUsd: charge.chargeUsd, note: "Auto order (sonradan tahsil): Amazon tutarı + $1" })
        : null;
      const chargeUsd = charge?.chargeUsd ?? 0;
      return { ok: true as const, finalChargeUsd: outcome === "paid" ? chargeUsd : 0, uncharged: true, tag, outcome, chargeUsd, userId: order.userId };
    }
    if (!legacy) return { ok: true as const, finalChargeUsd: reserved, uncharged: false, tag, outcome: null, chargeUsd: reserved };

    // Eski akış: provizyonu gerçek tutarla eşitle
    const total = amazonTotalUsd ?? roundUsd(reserved - ORDER_BOT_FEE_USD);
    const { finalChargeUsd, refundUsd } = settle(reserved, total);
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
    return { ok: true as const, finalChargeUsd, uncharged: false, tag, outcome: null, chargeUsd: finalChargeUsd };
  });

  if (!result.ok) return { ok: false };
  if (result.uncharged) {
    await notifyOwner("urgent", unchargedAlert(result.tag, plan, result.outcome, result.chargeUsd));
    if (result.outcome === "due") await notifyCustomerLowBalance(result.userId, "sipariş ücretinin tahsili", result.chargeUsd).catch(() => {});
  } else {
    await notifyOwner("info", `Auto order verildi: #${result.tag} · ${amazonOrderId} · müşteriden $${(result.finalChargeUsd ?? 0).toFixed(2)}`);
  }
  return { ok: true, finalChargeUsd: result.finalChargeUsd };
}

/**
 * Sipariş verilemedi. certain=true: "Siparişi ver"e basılmadı → çekilen para iade, Kaptan'a döner.
 * certain=false: basıldı ama sonuç okunamadı → bot_check (iade YOK, çift alım yok).
 */
export async function markBotOrderFailed(orderId: string, error: string, certain: boolean): Promise<boolean> {
  const info = await prisma.order.findUnique({ where: { id: orderId }, select: { ebayOrderId: true } });
  const tag = `#${info?.ebayOrderId ?? shortId(orderId)}`;
  if (!certain) {
    const res = await prisma.order.updateMany({
      where: { id: orderId, managedStatus: "bot_placing" },
      data: { managedStatus: "bot_check", autoOrderError: `Bot: ${error}`.slice(0, 300) },
    });
    if (res.count > 0) {
      await notifyOrderProblem(
        `${tag}: bot "Siparişi ver"e bastı ama sonucu okuyamadı (verildi mi belli değil). Hata: ${error}`.slice(0, 500),
        `Kontrol gerekiyor: ${tag} — bot siparişi verip vermediğini okuyamadı. Amazon'da bak, Kaptan Paneli'nden işaretle.`
      );
    }
    return res.count > 0;
  }
  const ok = await prisma.$transaction(async (tx) => {
    const order = await tx.order.findFirst({
      where: { id: orderId, managedStatus: "bot_placing" },
      select: { id: true, userId: true, botReservedUsd: true },
    });
    if (!order) return false;
    // botReservedUsd da kapıda: okumayla yazma arasında ücret çekildiyse iade eksik kalmasın
    const gate = await tx.order.updateMany({
      where: { id: order.id, managedStatus: "bot_placing", botReservedUsd: order.botReservedUsd },
      data: {
        managedStatus: "awaiting_admin",
        autoOrderStatus: "failed",
        autoOrderError: `Bot: ${error}`.slice(0, 300),
        ...CHARGE_CLEARED,
      },
    });
    if (gate.count === 0) return false;
    const refund = order.botReservedUsd ?? 0;
    if (refund > 0) {
      await tx.user.update({ where: { id: order.userId }, data: { creditBalanceUsd: { increment: refund } } });
      await tx.creditTransaction.create({
        data: { userId: order.userId, amountUsd: refund, type: "refund", refId: order.id, note: "Auto order: sipariş verilemedi — iade" },
      });
    }
    return true;
  });
  if (ok) {
    await notifyOrderProblem(
      `${tag}: bot siparişi veremedi → Kaptan'a düştü. Sebep: ${error}`.slice(0, 500),
      `Yeni iş: ${tag} — bot veremedi (${error.slice(0, 120)}). Kaptan Paneli › Siparişler'den elle ver.`
    );
  }
  return ok;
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
  try {
    await pushTrackingToEbay(orderId);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await notifyOwner("urgent", `eBay'e takip yüklenemedi (sipariş ${shortId(orderId)}, ${number}): ${msg}`.slice(0, 400), {
      dedupeKey: `ebaypush.${orderId}`,
    });
    throw err;
  }
}

/** Bot taraması için adaylar: verilmiş (takip bekleyen) + kontrol bekleyen bot siparişleri (site bazında). */
export async function botScanCandidates(market = "US") {
  const rows = await prisma.order.findMany({
    where: {
      trackingNumber: null,
      fulfillmentStatus: { notIn: ["cancelled", "fulfilled"] },
      ...(market === "US" ? { OR: [{ botMarket: "US" }, { botMarket: null }] } : { botMarket: market }),
      AND: [
        {
          OR: [
            { managedStatus: "awaiting_tracking_payment", amazonOrderId: { not: null } },
            { managedStatus: "bot_check" },
          ],
        },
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
