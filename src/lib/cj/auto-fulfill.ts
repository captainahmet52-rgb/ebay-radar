// Shopify siparişini CJ'den otomatik verme motoru (para hareketi var — dikkat).
//
// Akış (sahibin kararı, 2026-10-21 — "2. yol"):
//   1) kapı: pending|awaiting_balance → placing (atomik; aynı sipariş iki kez işlenmez)
//   2) Shopify'dan CANLI sipariş + adres (adres saklanmaz) → uygunluk + CJ planı
//   3) CJ'de sipariş: önce KENDİ numaramızla (LA-<id>) var mı diye bak, yoksa oluştur
//      (payType=3: yalnız oluştur → gerçek tutar öğrenilir)
//   4) tutar + hizmet payı satıcının bakiyesinden düşülür (atomik, ledger'lı);
//      bakiye yetmezse CJ siparişi silinir → awaiting_balance
//   5) sahibin CJ cüzdanından ödenir → placed
//   6) takip numarası gelince Shopify'da "gönderildi" (müşteriye e-posta) → shipped
// Belirsiz durumlar (ağ/zaman aşımı) "unknown"/"placing"de kalır ve reconcile CJ'deki
// gerçek duruma bakarak düzeltir: bakiye kesilmiş ama CJ ödenmemişse ödemeyi tamamlar
// ya da parayı iade eder. Çift sipariş/çift tahsil/kayıp para olmaması esastır.
import { prisma } from "@/lib/prisma";
import { decryptToken } from "@/lib/crypto";
import { CjApiError, isTransientCjError } from "./client";
import { createCjOrder, deleteCjOrder, getCjOrderDetail, payCjOrder } from "./orders";
import type { CjOrderDetail } from "./orders";
import {
  cjOrderNumberFor,
  fulfillmentChargeUsd,
  isEligibleForAutoFulfill,
  isLossCoveredByApproval,
  orderProfitCheck,
  planCjOrder,
  toCjShippingAddress,
  trackingFromCjOrder,
} from "./fulfillment-logic";
import type { PlannedLine } from "./fulfillment-logic";
import { isCjDataFresh } from "./logic";
import { SHOPIFY_PRICING } from "@/lib/shopify/pricing";
import { fetchOrderForFulfillment, fulfillOrderWithTracking } from "@/lib/shopify/fulfillment";
import type { OrderForFulfillment } from "@/lib/shopify/fulfillment";
import { notifyAutoFulfillAttention, notifyAutoFulfillFailed, notifyInsufficientBalance } from "@/lib/admin-notify";
import { notifyCustomerLowBalance } from "@/lib/customer-notify";

type Log = (msg: string) => void;

const FEE_PCT = parseFloat(process.env.SHOPIFY_FULFILLMENT_FEE_PCT ?? "0") || 0;
const PAID_CJ_STATUSES = new Set(["PENDING", "PROCESSING", "UNSHIPPED", "SHIPPED", "DELIVERED"]);
const UNPAID_CJ_STATUSES = new Set(["CREATED", "IN_CART", "UNPAID"]);

function errText(err: unknown): string {
  return (err instanceof Error ? err.message : String(err)).slice(0, 500);
}

/**
 * CJ'nin işi açıkça reddettiği hata (kodlu, 5xx olmayan yanıt). Ağ/zaman aşımı/5xx
 * belirsizdir (istek CJ'de işlenmiş olabilir); hız limiti/token hatası geçicidir —
 * ikisi de reconcile'a bırakılır, sipariş kalıcı "failed" olmaz.
 */
function isDefiniteCjRejection(err: unknown): boolean {
  return (
    err instanceof CjApiError &&
    err.code !== null &&
    (err.httpStatus === null || err.httpStatus < 500) &&
    !isTransientCjError(err)
  );
}

async function setStatus(orderId: string, status: string, error: string | null = null, extra: object = {}) {
  await prisma.shopifyOrder.update({
    where: { id: orderId },
    data: { autoFulfillStatus: status, autoFulfillError: error, ...extra },
  });
}

async function loadOrder(orderId: string) {
  return prisma.shopifyOrder.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      userId: true,
      name: true,
      shopifyOrderId: true,
      shopifyAccountId: true,
      stockIssueStatus: true,
      cjOrderId: true,
      cjOrderAttempt: true,
      autoFulfillApprovedLossUsd: true,
      fulfillChargedUsd: true,
      shopifyCreatedAt: true,
      shopifyAccount: {
        select: { shopDomain: true, accessTokenEncrypted: true, uninstalledAt: true, autoFulfillEnabled: true },
      },
    },
  });
}
type LoadedOrder = NonNullable<Awaited<ReturnType<typeof loadOrder>>>;

function tokenOf(order: LoadedOrder): string {
  const acc = order.shopifyAccount;
  if (!acc.accessTokenEncrypted || acc.uninstalledAt) throw new Error("Mağaza bağlantısı yok");
  return decryptToken(acc.accessTokenEncrypted);
}

// ── Para hareketleri (atomik kapılı) ────────────────────────────────────────

/** Bakiyeden tahsil — aynı sipariş iki kez tahsil edilemez (fulfillChargedUsd kapısı). */
async function chargeSeller(order: LoadedOrder, amountUsd: number): Promise<"ok" | "insufficient" | "already"> {
  try {
    return await prisma.$transaction(async (tx) => {
      const gate = await tx.shopifyOrder.updateMany({
        where: { id: order.id, fulfillChargedUsd: null },
        data: { fulfillChargedUsd: amountUsd },
      });
      if (gate.count === 0) return "already" as const;
      const reserve = await tx.user.updateMany({
        where: { id: order.userId, creditBalanceUsd: { gte: amountUsd } },
        data: { creditBalanceUsd: { decrement: amountUsd } },
      });
      if (reserve.count === 0) throw new Error("INSUFFICIENT_BALANCE"); // kapı da geri sarılır
      await tx.creditTransaction.create({
        data: {
          userId: order.userId,
          amountUsd: -amountUsd,
          type: "shopify_fulfillment",
          refId: order.id,
          note: `Shopify ${order.name} — CJ otomatik sipariş`,
        },
      });
      return "ok" as const;
    });
  } catch (err) {
    if (err instanceof Error && err.message === "INSUFFICIENT_BALANCE") return "insufficient";
    throw err;
  }
}

/** Tahsil edilen tutarı iade eder — iki kez iade edilemez. */
async function refundSeller(orderId: string, reason: string): Promise<number> {
  return prisma.$transaction(async (tx) => {
    const o = await tx.shopifyOrder.findUnique({
      where: { id: orderId },
      select: { userId: true, name: true, fulfillChargedUsd: true },
    });
    if (!o?.fulfillChargedUsd) return 0;
    const gate = await tx.shopifyOrder.updateMany({
      where: { id: orderId, fulfillChargedUsd: o.fulfillChargedUsd },
      data: { fulfillChargedUsd: null },
    });
    if (gate.count === 0) return 0;
    await tx.user.update({
      where: { id: o.userId },
      data: { creditBalanceUsd: { increment: o.fulfillChargedUsd } },
    });
    await tx.creditTransaction.create({
      data: { userId: o.userId, amountUsd: o.fulfillChargedUsd, type: "refund", refId: orderId, note: `Shopify ${o.name} — ${reason}` },
    });
    return o.fulfillChargedUsd;
  });
}

/**
 * CJ'de ödenmiş ama satıcıdan tahsil kaydı olmayan sipariş (yarıda kalmış deneme):
 * tahsil etmeyi dener; olmazsa admin elle bakar (sahibin CJ parası harcanmış durumda).
 */
async function chargeAlreadyPaidOrder(order: LoadedOrder, cjAmountUsd: number): Promise<void> {
  let result: string;
  try {
    result = await chargeSeller(order, fulfillmentChargeUsd(cjAmountUsd, FEE_PCT));
  } catch (err) {
    result = errText(err);
  }
  if (result !== "ok" && result !== "already") {
    await notifyAutoFulfillAttention(order.userId, order.name, `CJ ödenmiş ama satıcıdan tahsil edilemedi (${result}) — elle bakın`, "charge_missing").catch(() => {});
  }
}

// ── Plan ────────────────────────────────────────────────────────────────────

async function buildPlannedLines(
  order: LoadedOrder,
  lineItems: Array<{ id: string; quantity: number; productId: string | null }>
): Promise<{ lines: PlannedLine[]; estimatedCostUsd: number }> {
  const productIds = lineItems.map((li) => li.productId).filter((id): id is string => Boolean(id));
  const listings = await prisma.shopifyListing.findMany({
    where: { shopifyAccountId: order.shopifyAccountId, shopifyProductId: { in: productIds } },
    select: { shopifyProductId: true, product: { select: { shopifySupplierId: true } } },
  });
  const supplierIds = listings.map((l) => l.product.shopifySupplierId).filter((id): id is string => Boolean(id));
  const suppliers = await prisma.productSupplier.findMany({ where: { id: { in: supplierIds } } });
  const supplierById = new Map(suppliers.map((s) => [s.id, s]));
  const supplierByProduct = new Map(
    listings.map((l) => [l.shopifyProductId, l.product.shopifySupplierId ? supplierById.get(l.product.shopifySupplierId) : undefined])
  );

  const now = new Date();
  let estimatedCostUsd = 0;
  const lines: PlannedLine[] = lineItems.map((li) => {
    const s = li.productId ? supplierByProduct.get(li.productId) : undefined;
    if (!s) return { quantity: li.quantity, storeLineItemId: li.id, supplier: null };
    estimatedCostUsd += (s.costUsd + (s.shippingUsd ?? 0)) * li.quantity;
    return {
      quantity: li.quantity,
      storeLineItemId: li.id,
      supplier: {
        vid: s.externalVariantId,
        logisticName: s.logisticName,
        fromCountryCode: s.fromCountryCode,
        sellable: isCjDataFresh(s.lastCheckedAt, s.lastError, now) && s.stockQty >= li.quantity,
      },
    };
  });
  return { lines, estimatedCostUsd };
}

// ── Ortak adımlar ───────────────────────────────────────────────────────────

/**
 * Ödenmemiş CJ siparişini bırakır: siler, deneme numarasını artırır (sonraki deneme
 * yeni numarayla açılır — eski numara iptal/silinmiş siparişi döndürmesin).
 */
async function abandonCjOrder(orderId: string, cjOrderId: string, log: Log): Promise<void> {
  try {
    await deleteCjOrder(cjOrderId);
  } catch (err) {
    // Silinemedi: cjOrderId kalır → sonraki deneme bu ÖDENMEMİŞ siparişi bulup kullanır
    log(`CJ siparişi silinemedi (${cjOrderId}): ${errText(err)}`);
    return;
  }
  await prisma.shopifyOrder.update({
    where: { id: orderId },
    data: { cjOrderId: null, cjOrderAttempt: { increment: 1 } },
  });
}

/**
 * payBalance hata verdi. Para İADESİNDEN ÖNCE CJ'ye tekrar sorulur: ödeme aslında
 * geçmiş olabilir (yanıt kayboldu / "zaten ödendi" reddi). Yalnız CJ siparişin
 * ödenmediğini net söylerse iade edilir; diğer her durum belirsizdir.
 */
async function settlePayError(order: LoadedOrder, cjOrderId: string, payErr: unknown, log: Log): Promise<string> {
  if (!isDefiniteCjRejection(payErr)) {
    await setStatus(order.id, "unknown", `CJ ödeme yanıtı alınamadı: ${errText(payErr)}`, { cjOrderId });
    return "unknown";
  }
  let detail: CjOrderDetail | null;
  try {
    detail = await getCjOrderDetail(cjOrderId);
  } catch (err) {
    await setStatus(order.id, "unknown", `CJ ödeme reddi teyit edilemedi: ${errText(err)}`, { cjOrderId });
    return "unknown";
  }
  const status = detail?.orderStatus ?? null;
  if (status && PAID_CJ_STATUSES.has(status)) {
    await setStatus(order.id, "placed", null, { cjOrderId });
    return "placed";
  }
  if (detail && status !== "CANCELLED" && !(status && UNPAID_CJ_STATUSES.has(status))) {
    await setStatus(order.id, "unknown", `CJ durumu tanınmadı: ${status ?? "?"}`, { cjOrderId });
    return "unknown";
  }
  // CJ: ödenmedi / iptal / yok → satıcıya iade, CJ siparişini bırak
  const refunded = await refundSeller(order.id, "CJ ödemesi yapılamadı, iade");
  await abandonCjOrder(order.id, cjOrderId, log);
  await setStatus(order.id, "failed", `CJ ödemesi reddedildi (CJ cüzdanı?): ${errText(payErr)}`);
  await notifyAutoFulfillFailed(order.userId, order.name, `CJ ödemesi reddedildi: ${errText(payErr)} (iade: $${refunded.toFixed(2)})`).catch(() => {});
  return "failed";
}

/** Canlı Shopify siparişi otomatik verilebilir mi? Değilse "manual" sebebi döner. */
function manualReasonFor(order: LoadedOrder, live: OrderForFulfillment): string | null {
  if (live.test) return "Shopify test siparişi — otomatik verilmez";
  if (live.hasMoreLineItems) return "Siparişte 50'den fazla kalem var — elle ver";
  const eligible =
    isEligibleForAutoFulfill({
      autoFulfillEnabled: order.shopifyAccount.autoFulfillEnabled,
      financialStatus: live.financialStatus,
      stockIssueStatus: order.stockIssueStatus,
      cancelled: live.cancelled,
    }) && live.fulfillmentStatus === "UNFULFILLED";
  if (!eligible) {
    return `Otomatik sipariş uygun değil (ödeme: ${live.financialStatus ?? "?"}, kargo: ${live.fulfillmentStatus ?? "?"})`;
  }
  return null;
}

/** Müşteri geliri (USD) — USD dışı mağazada bilinmez (null → kontrol atlanır). */
function revenueUsdOf(live: OrderForFulfillment): number | null {
  return live.revenue && live.revenue.currency === "USD" ? live.revenue.amount : null;
}

/**
 * Zarar koruması: tahsil edilecek tutar müşterinin ödediğini (kabul sınırının ötesinde)
 * aşıyorsa ve satıcı bu kadar zararı onaylamadıysa sipariş durur. Zararı döner; geçerse null.
 */
function detectLoss(
  order: LoadedOrder,
  live: OrderForFulfillment,
  chargeUsd: number,
  log: Log
): { lossUsd: number; message: string } | null {
  const revenueUsd = revenueUsdOf(live);
  if (revenueUsd === null) {
    log(`Zarar kontrolü yapılamadı (${order.name}): mağaza para birimi ${live.revenue?.currency ?? "?"}, USD değil`);
    return null;
  }
  const check = orderProfitCheck({
    revenueUsd,
    chargeUsd,
    paymentFeeRate: SHOPIFY_PRICING.paymentFeeRate,
    paymentFixedFeeUsd: SHOPIFY_PRICING.paymentFixedFeeUsd,
    maxLossUsd: SHOPIFY_PRICING.maxOrderLossUsd,
  });
  if (check.ok || check.profitUsd === null) return null;
  const lossUsd = -check.profitUsd;
  if (isLossCoveredByApproval(lossUsd, order.autoFulfillApprovedLossUsd)) return null;
  return {
    lossUsd,
    message:
      `Zararına sipariş: müşteri $${revenueUsd.toFixed(2)} ödedi, tedarikçi tutarı $${chargeUsd.toFixed(2)} ` +
      `→ zarar $${lossUsd.toFixed(2)} (ödeme ücretleri dahil). Onaylarsan yine de verilir.`,
  };
}

const PLAN_FAIL_TEXT = {
  not_cj: "Siparişte CJ'ye bağlı olmayan ürün var — elle ver",
  out_of_stock: "CJ'de stok yok ya da stok bilgisi eski",
  mixed_warehouses: "Ürünler farklı CJ depolarında — elle ver",
  no_logistics: "CJ kargo bilgisi eksik",
} as const;

// ── Sipariş verme ───────────────────────────────────────────────────────────

/** Bekleyen bir siparişi CJ'den vermeyi dener; son durumu döner. */
export async function placeAutoFulfillOrder(orderId: string, log: Log): Promise<string> {
  const claimed = await prisma.shopifyOrder.updateMany({
    where: { id: orderId, autoFulfillStatus: { in: ["pending", "awaiting_balance"] } },
    data: { autoFulfillStatus: "placing", autoFulfillAttemptAt: new Date() },
  });
  if (claimed.count === 0) return "skipped";

  const order = await loadOrder(orderId);
  if (!order) return "skipped";

  // 1) Canlı sipariş + uygunluk + plan (henüz para hareketi yok)
  let live: OrderForFulfillment | null;
  try {
    live = await fetchOrderForFulfillment(order.shopifyAccount.shopDomain, tokenOf(order), order.shopifyOrderId);
  } catch (err) {
    await setStatus(order.id, "pending", `Shopify okunamadı: ${errText(err)}`);
    return "pending";
  }
  if (!live) {
    await setStatus(order.id, "manual", "Sipariş Shopify'da bulunamadı");
    return "manual";
  }
  const manualReason = manualReasonFor(order, live);
  if (manualReason) {
    await setStatus(order.id, "manual", manualReason);
    return "manual";
  }

  const { lines, estimatedCostUsd } = await buildPlannedLines(order, live.lineItems);
  const plan = planCjOrder(lines);
  if (!plan.ok) {
    await setStatus(order.id, "manual", PLAN_FAIL_TEXT[plan.reason]);
    return "manual";
  }
  const address = toCjShippingAddress(live.shippingAddress, live.email);
  if (!address.ok) {
    await setStatus(order.id, "manual", `Kargo adresi eksik: ${address.missing.join(", ")}`);
    return "manual";
  }

  // Zarar ön kontrolü (tahmini maliyetle): belli bir zarar varsa CJ'de sipariş açma
  const estimatedLoss = detectLoss(order, live, fulfillmentChargeUsd(Math.max(estimatedCostUsd, 0.01), FEE_PCT), log);
  if (estimatedLoss) {
    await setStatus(order.id, "loss_review", estimatedLoss.message, { autoFulfillLossUsd: estimatedLoss.lossUsd });
    return "loss_review";
  }

  // Bakiye ön kontrolü: yetmeyeceği belliyse CJ'de boşuna sipariş açma
  const user = await prisma.user.findUnique({ where: { id: order.userId }, select: { creditBalanceUsd: true } });
  if ((user?.creditBalanceUsd ?? 0) < fulfillmentChargeUsd(Math.max(estimatedCostUsd, 0.01), FEE_PCT)) {
    await setStatus(order.id, "awaiting_balance", "Bakiye yetersiz — yükleme bekleniyor");
    await notifyInsufficientBalance(order.userId, "Shopify otomatik sipariş").catch(() => {});
    await notifyCustomerLowBalance(order.userId, "Shopify otomatik sipariş").catch(() => {});
    return "awaiting_balance";
  }

  // 2) CJ siparişi: önceki yarım denemeden kalmış olabilir → önce kendi numaramızla sor.
  //    getCjOrderDetail "yok"u null döner; HER hata belirsizdir → oluşturma (çift sipariş).
  const orderNumber = cjOrderNumberFor(order.id, order.cjOrderAttempt);
  let existing: CjOrderDetail | null;
  try {
    existing = await getCjOrderDetail(order.cjOrderId ?? orderNumber);
  } catch (err) {
    await setStatus(order.id, "pending", `CJ sorgulanamadı: ${errText(err)}`);
    return "pending";
  }

  let cjOrderId: string;
  let cjAmountUsd: number;
  if (existing?.orderId) {
    const status = existing.orderStatus;
    if (status === "CANCELLED") {
      // Eski deneme iptal: yeni numarayla bir sonraki turda yeniden açılır
      await refundSeller(order.id, "Önceki CJ siparişi iptal, iade");
      await prisma.shopifyOrder.update({
        where: { id: order.id },
        data: { autoFulfillStatus: "pending", cjOrderId: null, cjOrderAttempt: { increment: 1 } },
      });
      return "pending";
    }
    if (status && PAID_CJ_STATUSES.has(status)) {
      // CJ'de zaten ödenmiş → İKİNCİ ÖDEME YOK; tahsil kaydı yoksa şimdi tahsil et
      if (!order.fulfillChargedUsd) await chargeAlreadyPaidOrder(order, existing.orderAmountUsd ?? 0);
      await setStatus(order.id, "placed", null, { cjOrderId: existing.orderId });
      return "placed";
    }
    if (!status || !UNPAID_CJ_STATUSES.has(status)) {
      await setStatus(order.id, "unknown", `CJ durumu tanınmadı: ${status ?? "?"}`, { cjOrderId: existing.orderId });
      return "unknown";
    }
    cjOrderId = existing.orderId;
    cjAmountUsd = existing.orderAmountUsd ?? 0;
  } else {
    try {
      const created = await createCjOrder({
        orderNumber,
        address: address.address,
        fromCountryCode: plan.fromCountryCode,
        logisticName: plan.logisticName,
        products: plan.products,
        storeOrderTimeSec: Math.floor(order.shopifyCreatedAt.getTime() / 1000),
      });
      cjOrderId = created.orderId;
      cjAmountUsd = created.orderAmountUsd;
    } catch (err) {
      if (isDefiniteCjRejection(err)) {
        await setStatus(order.id, "failed", `CJ siparişi reddetti: ${errText(err)}`);
        await notifyAutoFulfillFailed(order.userId, order.name, errText(err)).catch(() => {});
        return "failed";
      }
      // Ağ/zaman aşımı/5xx: CJ'de oluşmuş olabilir → reconcile numarayla teyit eder
      await setStatus(order.id, "unknown", `CJ yanıtı alınamadı: ${errText(err)}`);
      return "unknown";
    }
  }
  await prisma.shopifyOrder.update({ where: { id: order.id }, data: { cjOrderId } });

  // Zarar kontrolü (CJ'nin gerçek tutarıyla) — tahsilattan ÖNCE; ödenmemiş siparişi bırak
  const actualLoss = cjAmountUsd > 0 ? detectLoss(order, live, fulfillmentChargeUsd(cjAmountUsd, FEE_PCT), log) : null;
  if (actualLoss && !order.fulfillChargedUsd) {
    await abandonCjOrder(order.id, cjOrderId, log);
    await setStatus(order.id, "loss_review", actualLoss.message, { autoFulfillLossUsd: actualLoss.lossUsd });
    return "loss_review";
  }

  // 3) Bakiyeden tahsil (gerçek CJ tutarı + hizmet payı)
  let charge: "ok" | "insufficient" | "already";
  try {
    charge = await chargeSeller(order, fulfillmentChargeUsd(cjAmountUsd, FEE_PCT));
  } catch (err) {
    // Tutar okunamadı vb. — ödenmemiş CJ siparişini bırakma
    await abandonCjOrder(order.id, cjOrderId, log);
    await setStatus(order.id, "failed", `Tahsilat yapılamadı: ${errText(err)}`);
    await notifyAutoFulfillFailed(order.userId, order.name, errText(err)).catch(() => {});
    return "failed";
  }
  if (charge === "insufficient") {
    await abandonCjOrder(order.id, cjOrderId, log);
    await setStatus(order.id, "awaiting_balance", "Bakiye yetersiz — yükleme bekleniyor");
    await notifyInsufficientBalance(order.userId, "Shopify otomatik sipariş").catch(() => {});
    await notifyCustomerLowBalance(order.userId, "Shopify otomatik sipariş").catch(() => {});
    return "awaiting_balance";
  }

  // 4) Sahibin CJ cüzdanından öde
  try {
    await payCjOrder(cjOrderId);
  } catch (err) {
    return settlePayError(order, cjOrderId, err, log);
  }

  await setStatus(order.id, "placed");
  log(`Sipariş verildi: ${order.name} → CJ ${cjOrderId} ($${cjAmountUsd.toFixed(2)})`);
  return "placed";
}

// ── Belirsiz durumları düzelt ───────────────────────────────────────────────

/** "unknown" ya da takılmış "placing" siparişi CJ'deki gerçek duruma göre düzeltir. */
export async function reconcileAutoFulfillOrder(orderId: string, log: Log): Promise<string> {
  const order = await loadOrder(orderId);
  if (!order) return "skipped";

  // getCjOrderDetail "yok"u null döner; her hata belirsiz → dokunma
  let detail: CjOrderDetail | null;
  try {
    detail = await getCjOrderDetail(order.cjOrderId ?? cjOrderNumberFor(order.id, order.cjOrderAttempt));
  } catch (err) {
    log(`Reconcile: CJ sorgulanamadı (${order.name}): ${errText(err)}`);
    return "unknown";
  }

  if (!detail?.orderId) {
    // CJ'de sipariş oluşmamış: para kesildiyse iade, yeniden sıraya al
    await refundSeller(order.id, "CJ siparişi oluşmadı, iade");
    await setStatus(order.id, "pending", null, { cjOrderId: null });
    return "pending";
  }

  const status = detail.orderStatus;
  if (status === "CANCELLED") {
    const refunded = await refundSeller(order.id, "CJ siparişi iptal, iade");
    await setStatus(order.id, "failed", "CJ siparişi iptal edildi", { cjOrderId: null, cjOrderAttempt: { increment: 1 } });
    await notifyAutoFulfillFailed(order.userId, order.name, `CJ siparişi iptal (iade: $${refunded.toFixed(2)})`).catch(() => {});
    return "failed";
  }

  if (status && PAID_CJ_STATUSES.has(status)) {
    if (!order.fulfillChargedUsd) await chargeAlreadyPaidOrder(order, detail.orderAmountUsd ?? 0);
    await setStatus(order.id, "placed", null, { cjOrderId: detail.orderId });
    return "placed";
  }

  if (status && UNPAID_CJ_STATUSES.has(status)) {
    if (!order.fulfillChargedUsd) {
      // Tahsil edilmemiş → normal akış mevcut CJ siparişini bulup tahsil edip öder
      await setStatus(order.id, "pending", null, { cjOrderId: detail.orderId });
      return "pending";
    }
    // Tahsil edildi ama CJ ödenmedi → ödemeyi tamamla
    try {
      await payCjOrder(detail.orderId);
    } catch (err) {
      return settlePayError(order, detail.orderId, err, log);
    }
    await setStatus(order.id, "placed", null, { cjOrderId: detail.orderId });
    return "placed";
  }

  log(`Reconcile: CJ durumu tanınmadı (${order.name}): ${status ?? "?"}`);
  return "unknown";
}

// ── Takip numarası → Shopify ────────────────────────────────────────────────

/** Verilmiş siparişin takip numarası geldiyse Shopify'da "gönderildi" yapar. */
export async function syncAutoFulfillTracking(orderId: string, log: Log): Promise<string> {
  const order = await loadOrder(orderId);
  if (!order?.cjOrderId) return "skipped";

  const detail = await getCjOrderDetail(order.cjOrderId);
  if (detail?.orderStatus === "CANCELLED") {
    const refunded = await refundSeller(order.id, "CJ siparişi iptal etti, iade");
    await setStatus(order.id, "failed", "CJ siparişi iptal etti");
    await notifyAutoFulfillFailed(order.userId, order.name, `CJ siparişi iptal etti (iade: $${refunded.toFixed(2)})`).catch(() => {});
    return "failed";
  }
  const tracking = trackingFromCjOrder(detail);
  if (!tracking) return "placed";

  let fulfilled: boolean;
  try {
    fulfilled = await fulfillOrderWithTracking(order.shopifyAccount.shopDomain, tokenOf(order), order.shopifyOrderId, {
      number: tracking.number,
      company: tracking.company,
      url: detail?.trackingUrl ?? null,
    });
  } catch (err) {
    // Shopify'a yazılamadı (yetki/bağlantı) — bir sonraki turda tekrar denenir, satıcı görür
    const msg = `Takip numarası Shopify'a yazılamadı: ${errText(err)}`;
    await prisma.shopifyOrder.update({
      where: { id: order.id },
      data: { autoFulfillError: msg, trackingNumber: tracking.number, trackingCompany: tracking.company },
    });
    await notifyAutoFulfillAttention(order.userId, order.name, msg).catch(() => {});
    return "placed";
  }

  if (!fulfilled) {
    // Açık gönderim yok: sipariş Shopify'da iptal edilmiş ya da elle gönderilmiş
    const msg = `CJ kargoladı (takip: ${tracking.number}) ama Shopify'da açık gönderim yok — sipariş iptal edilmiş ya da elle gönderilmiş olabilir`;
    await setStatus(order.id, "manual", msg, { trackingNumber: tracking.number, trackingCompany: tracking.company });
    await notifyAutoFulfillAttention(order.userId, order.name, msg).catch(() => {});
    return "manual";
  }

  await setStatus(order.id, "shipped", null, { trackingNumber: tracking.number, trackingCompany: tracking.company });
  log(`Kargoya verildi: ${order.name} → ${tracking.number}`);
  return "shipped";
}
