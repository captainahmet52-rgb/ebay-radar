/**
 * eBay sipariş kargolama akışı — İKİ AŞAMA.
 *
 * 1) claimTrackingForOrder: cüzdandan $0.43 rezerve → çevirme sağlayıcısından GEÇERLİ takip
 *    no al → kaydet + kullanıcıya göster (REVEAL). eBay'e HENÜZ yüklemez.
 *    Hata olursa cüzdan iade edilir.
 * 2) pushTrackingToEbay: kullanıcı "eBay'e Gönder" deyince kayıtlı numarayı
 *    müşterinin eBay mağazasına (OAuth token'ıyla) yükler → "kargolandı".
 *
 * fulfillEbayOrder = ikisini arka arkaya çağırır (eski otomatik akış / verify-order için).
 *
 * Müşteri cüzdanı yetersizse admin'e bildirim. Çevirme sağlayıcısı şu an yok (kapalı):
 * claimTrackingForOrder ücret almadan TrackingConversionDisabledError fırlatır; takip
 * numarası setOrderTracking ile elle / eklentiden girilir.
 * Token/secret loglanmaz.
 */

import { prisma } from "@/lib/prisma";
import {
  convertTracking,
  isTrackingConversionEnabled,
  TRACKING_CONVERSION_FEE_USD,
  TrackingConversionDisabledError,
} from "@/lib/tracking";
import { findCarrier, guessCarrierFromNumber, isAmazonTbaNumber, isPlausibleTrackingNumber } from "@/lib/carriers";
import { createShippingFulfillment } from "@/lib/ebay/fulfillment";
import { notifyInsufficientBalance } from "@/lib/admin-notify";
import { notifyCustomerLowBalance } from "@/lib/customer-notify";

/** Müşteri cüzdanı kargolama ücretine yetmiyor. */
export class InsufficientWalletError extends Error {
  constructor() {
    super("Yetersiz bakiye — kargolama yapılamadı");
    this.name = "InsufficientWalletError";
  }
}

/** Kayıtlı kargo adını eBay'in beklediği koda çevirir. */
function ebayCarrierCode(carrier: string): string {
  return findCarrier(carrier)?.ebayCode ?? carrier.toUpperCase();
}

export interface ClaimResult {
  trackingNumber: string;
  carrierCode: string;
}

export interface FulfillResult {
  trackingNumber: string;
  carrierCode: string;
}

export async function reserveTrackingFee(userId: string, orderId: string, fee: number, note: string): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const r = await tx.user.updateMany({ where: { id: userId, creditBalanceUsd: { gte: fee } }, data: { creditBalanceUsd: { decrement: fee } } });
    if (r.count === 0) return false;
    await tx.creditTransaction.create({ data: { userId, amountUsd: -fee, type: "tracking_conversion", refId: orderId, note } });
    return true;
  });
}

export async function refundTrackingFee(userId: string, orderId: string, fee: number, note: string): Promise<void> {
  await prisma.$transaction([
    prisma.user.update({ where: { id: userId }, data: { creditBalanceUsd: { increment: fee } } }),
    prisma.creditTransaction.create({ data: { userId, amountUsd: fee, type: "refund", refId: orderId, note } }),
  ]);
}

/**
 * 1. AŞAMA — Takip numarası üret (çevirme sağlayıcısı) + cüzdandan $0.43 düş + kaydet.
 * eBay'e YÜKLEMEZ; numarayı döndürür (kullanıcı ekranında gösterilir).
 * Idempotent: numara zaten üretilmişse tekrar ücret almaz, mevcut numarayı döndürür.
 * @throws InsufficientWalletError | TrackingConversionDisabledError | Error
 */
export async function claimTrackingForOrder(orderId: string): Promise<ClaimResult> {
  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order) throw new Error("Sipariş bulunamadı");

  // Zaten üretilmiş → tekrar ücret alma (idempotent)
  if (order.trackingNumber) {
    return { trackingNumber: order.trackingNumber, carrierCode: order.carrierCode ?? "usps" };
  }
  if (!order.ebayOrderId || !order.ebayLineItemId) {
    throw new Error("eBay sipariş/satır bilgisi eksik — takip oluşturulamaz");
  }
  // Çevirme kapalıysa ÜCRET ALMADAN dur (bu kapı cüzdan rezervasyonundan ÖNCE kalmalı)
  if (!isTrackingConversionEnabled()) throw new TrackingConversionDisabledError();

  const FEE = TRACKING_CONVERSION_FEE_USD;

  // Ücreti rezerve et + borç kaydını AYNI transaction'da yaz. Böylece para hareketi
  // HER ZAMAN denetlenebilir (ledger'da iz kalır) — decrement sonrası kilitlenme
  // penceresinde "parası gitti ama kaydı yok" durumu olmaz. updateMany koşulu (yeterli
  // bakiye) atomik overdraft korumasını sağlar.
  const reserved = await reserveTrackingFee(order.userId, order.id, FEE, "eBay takip kodu üretimi");
  if (!reserved) {
    await notifyInsufficientBalance(order.userId, "takip kodu oluşturma").catch(() => {});
    await notifyCustomerLowBalance(order.userId, "takip kodu oluşturma", FEE).catch(() => {});
    throw new InsufficientWalletError();
  }

  try {
    const conv = await convertTracking(order.amazonTrackingNo ?? "", {
      city: order.shipToCity ?? undefined,
      state: order.shipToState ?? undefined,
      zip: order.shipToZip ?? undefined,
      country: order.shipToCountry ?? "US",
    });

    await prisma.order.update({
      where: { id: order.id },
      data: {
        trackingNumber: conv.trackingNumber,
        carrierCode: conv.carrierCode,
        // Managed akıştaysa: numara hazır, eBay'e gönderilmeyi bekliyor
        ...(order.managedStatus
          ? { managedStatus: "awaiting_ebay_push", trackingChargePaidAt: new Date() }
          : {}),
      },
    });

    return { trackingNumber: conv.trackingNumber, carrierCode: conv.carrierCode };
  } catch (err) {
    // Hata → cüzdanı iade et + ledger
    await refundTrackingFee(order.userId, order.id, FEE, "Takip üretimi başarısız — iade");

    throw err;
  }
}

/**
 * Takip numarasını ELLE / EKLENTİDEN kaydeder (ücretsiz). Örn. Amazon siparişinin
 * kargo numarası ya da Aquiline numarası. Zaten eBay'e yüklenmişse değiştirmez.
 * @throws Error geçersiz numara / bilinmeyen kargo / sipariş yok
 */
export async function setOrderTracking(
  orderId: string,
  userId: string,
  trackingNumber: string,
  carrier: string
): Promise<{ trackingNumber: string; carrierCode: string }> {
  const number = trackingNumber.replace(/\s+/g, "");
  if (!isPlausibleTrackingNumber(number)) throw new Error("Takip numarası geçersiz görünüyor");
  const c = findCarrier(carrier);
  if (!c) throw new Error("Kargo firması tanınmadı");
  const order = await prisma.order.findFirst({ where: { id: orderId, userId } });
  if (!order) throw new Error("Sipariş bulunamadı");
  if (order.ebayFulfillmentId) throw new Error("Bu siparişin takibi zaten eBay'e yüklendi");
  await prisma.order.update({
    where: { id: order.id },
    data: {
      trackingNumber: number,
      carrierCode: c.key,
      ...(order.managedStatus ? { managedStatus: "awaiting_ebay_push" } : {}),
    },
  });
  return { trackingNumber: number, carrierCode: c.key };
}

/**
 * 2. AŞAMA — Kayıtlı takip numarasını müşterinin eBay mağazasına yükler.
 * Idempotent: zaten yüklenmişse tekrar yüklemez. Ücret almaz (1. aşamada alındı);
 * bu yüzden eBay hatasında iade YOK — kullanıcı tekrar "eBay'e Gönder" diyebilir.
 * @throws Error
 */
export async function pushTrackingToEbay(orderId: string): Promise<FulfillResult> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { listing: { include: { ebayAccount: true } } },
  });
  if (!order) throw new Error("Sipariş bulunamadı");

  // Zaten yüklenmiş → idempotent
  if (order.ebayFulfillmentId || order.fulfillmentStatus === "fulfilled") {
    return { trackingNumber: order.trackingNumber ?? "", carrierCode: order.carrierCode ?? "usps" };
  }
  if (!order.trackingNumber) {
    throw new Error("Önce takip kodu oluşturulmalı");
  }
  if (!order.ebayOrderId || !order.ebayLineItemId) {
    throw new Error("eBay sipariş/satır bilgisi eksik — kargo yüklenemez");
  }

  const account = order.listing.ebayAccount;

  const fulfillmentId = await createShippingFulfillment(
    account.id,
    order.ebayOrderId,
    order.trackingNumber,
    ebayCarrierCode(order.carrierCode ?? "usps"),
    order.ebayLineItemId
  );

  await prisma.order.update({
    where: { id: order.id },
    data: {
      ebayFulfillmentId: fulfillmentId,
      shippedAt: new Date(),
      fulfillmentStatus: "fulfilled",
      ...(order.managedStatus ? { managedStatus: "completed" } : {}),
    },
  });

  return { trackingNumber: order.trackingNumber, carrierCode: order.carrierCode ?? "usps" };
}

export type ManagedTrackingResult = "pushed" | "not_ready" | "unknown_carrier" | "needs_conversion";

/**
 * "Siparişi biz verelim" ($1 hizmet) akışı: kullanıcı ödemiş + admin Amazon takip
 * numarasını girmişse numarayı ÜCRETSİZ kaydedip eBay'e yükler. Takip çevirme
 * açıksa dokunmaz — o akışta kullanıcı ücretli takip adımını kullanır.
 * Hangi sırayla gelirse gelsin (önce ödeme ya da önce takip) iki uçtan da çağrılır.
 * @throws Error eBay yükleme hatası
 */
export async function deliverManagedTracking(orderId: string): Promise<ManagedTrackingResult> {
  if (isTrackingConversionEnabled()) return "not_ready";
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { id: true, managedStatus: true, amazonTrackingNo: true, trackingNumber: true },
  });
  if (!order || order.managedStatus !== "awaiting_tracking_payment") return "not_ready";
  if (order.trackingNumber || !order.amazonTrackingNo) return "not_ready";

  const number = order.amazonTrackingNo.replace(/\s+/g, "");
  if (isAmazonTbaNumber(number)) return "needs_conversion";
  const carrier = guessCarrierFromNumber(number);
  if (!carrier || !isPlausibleTrackingNumber(number)) return "unknown_carrier";

  // Koşullu geçiş: iki uç aynı anda çağırırsa yalnız biri kaydeder
  const gate = await prisma.order.updateMany({
    where: { id: order.id, managedStatus: "awaiting_tracking_payment", trackingNumber: null },
    data: { trackingNumber: number, carrierCode: carrier.key, managedStatus: "awaiting_ebay_push" },
  });
  if (gate.count === 0) return "not_ready";

  await pushTrackingToEbay(order.id);
  return "pushed";
}

/**
 * Tek seferde kargola (eski otomatik akış / verify-order auto-fulfill için):
 * takip no üret → eBay'e yükle.
 * @throws InsufficientWalletError | TrackingConversionDisabledError | Error
 */
export async function fulfillEbayOrder(orderId: string): Promise<FulfillResult> {
  await claimTrackingForOrder(orderId);
  return pushTrackingToEbay(orderId);
}
