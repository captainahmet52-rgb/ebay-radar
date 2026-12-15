/**
 * Admin bildirimleri — özellikle kredi cüzdanı (bakiye) uyarıları.
 *
 * Kritik iş kuralı: kullanıcının bakiyesi biterse takip kodu (tracking) dönüşümü
 * yapılamaz → sipariş geçerli kargosuz kalır → eBay hesap riski. Bu yüzden bakiye
 * bitince/azalınca admin panele bildirim düşer; admin görüp yükletir/uyarır.
 */

import { prisma } from "@/lib/prisma";
import { notifyOwner } from "@/lib/ops/notify";

/** Bu eşiğin altına düşen bakiye için "düşük bakiye" uyarısı üretilir (USD). */
export const LOW_BALANCE_THRESHOLD_USD = 2;

/**
 * Aynı kullanıcı + tip için OKUNMAMIŞ bir bildirim varsa tekrar oluşturmaz
 * (admin paneli spam'lenmesin). Yeni bildirim oluşturduysa true döner.
 */
export async function createIfNotDuplicate(params: {
  type: string;
  title: string;
  message: string;
  userId?: string | null;
  userEmail?: string | null;
}): Promise<boolean> {
  const existing = await prisma.adminNotification.findFirst({
    where: { type: params.type, userId: params.userId ?? null, isRead: false },
    select: { id: true },
  });
  if (existing) return false;

  await prisma.adminNotification.create({
    data: {
      type: params.type,
      title: params.title,
      message: params.message,
      userId: params.userId ?? null,
      userEmail: params.userEmail ?? null,
    },
  });
  // Yalnız YENİ oluşan satır sahibe Telegram'a gider (tekilleştirilen gitmez). Hata akışı bozmaz.
  await notifyOwner(ownerLevelFor(params.type), `${params.title}\n${params.message}`).catch((err) =>
    console.warn("[admin-notify] sahip bildirimi gönderilemedi:", err instanceof Error ? err.message : "hata")
  );
  return true;
}

/** Bu tipler sahibe "acil" gider (para/sipariş/mağaza riski); kalanı "bilgi". */
const URGENT_TYPES = new Set([
  "balance_empty",
  "scraper_credits",
  "scraper_failing",
  "exchange_rate_stale",
  "shopify_stock_refund_failed",
  "shopify_stock_manual_required",
  "shopify_auto_fulfill_failed",
  "shopify_auto_fulfill_charge_missing",
  "ebay_store_disconnected",
]);

export function ownerLevelFor(type: string): "urgent" | "info" {
  return URGENT_TYPES.has(type) ? "urgent" : "info";
}

/**
 * Döviz kuru API'si uzun süre erişilemez ve sistem bayat/statik kurla fiyatlama
 * yapmak zorunda kaldığında admin'e uyarı — yanlış marjla satış riski.
 */
export async function notifyExchangeRateStale(detail: string): Promise<void> {
  await createIfNotDuplicate({
    type: "exchange_rate_stale",
    title: "⚠️ Döviz kuru güncellenemiyor",
    message: `Fiyat hesaplamaları güncel olmayan kurla yapılıyor. ${detail}`,
  });
}

/** Bakiye yetersiz olduğu için bir işlem yapılamadı → admin paneline KRİTİK uyarı. */
export async function notifyInsufficientBalance(
  userId: string,
  context = "takip kodu çevirme"
): Promise<void> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, creditBalanceUsd: true },
  });
  await createIfNotDuplicate({
    type: "balance_empty",
    title: "Bakiye yetersiz — işlem yapılamadı",
    message: `${user?.email ?? userId} kullanıcısının bakiyesi yetersiz ($${(user?.creditBalanceUsd ?? 0).toFixed(2)}). "${context}" yapılamadı. Bakiye yüklenmeli.`,
    userId,
    userEmail: user?.email ?? null,
  });
}

/**
 * Scraper (ScrapingBee) kotası/kredisi bitti → admin paneline KRİTİK uyarı.
 * Bu biterse TÜM stok/fiyat takibi durur → oversell + eBay hesap riski.
 */
export async function notifyScraperOutOfCredits(detail = ""): Promise<void> {
  await createIfNotDuplicate({
    type: "scraper_credits",
    title: "Scraper kotası BİTTİ (ScrapingBee)",
    message: `ScrapingBee kotası/kredisi tükendi${detail ? ` (${detail})` : ""}. TÜM stok/fiyat takibi durdu → oversell riski. ACİL kota yükle: scrapingbee.com`,
  });
}

/**
 * Scraper kotası eşiği (örn. %80) geçti → admin paneline ÖN-UYARI (kota bitmeden).
 * Kota bitmeden haber verir ki sürpriz kesinti olmasın.
 */
export async function notifyScraperQuotaLow(used: number, max: number, pct: number): Promise<void> {
  await createIfNotDuplicate({
    type: "scraper_quota_low",
    title: `Scraper kotası %${Math.round(pct * 100)} doldu`,
    message: `ScrapingBee kotası ${used}/${max} (%${Math.round(pct * 100)}) kullanıldı. Bitmeden kota yükle — bitince TÜM stok takibi durur: scrapingbee.com`,
  });
}

/**
 * Scraper sürekli hata veriyor (kota dışı) → admin paneline uyarı.
 * Tek tük hata normaldir; bu yalnızca bir ürün güvenlik için duraklatıldığında çağrılır.
 */
export async function notifyScraperFailing(asin: string, detail = ""): Promise<void> {
  await createIfNotDuplicate({
    type: "scraper_failing",
    title: "Stok taranamıyor — ürün güvenlik için duraklatıldı",
    message: `ASIN ${asin} uzun süredir taranamadı${detail ? ` (${detail})` : ""}. Bayat veriyle satış riskine karşı listing'leri duraklatıldı. Tarama düzelince otomatik geri açılır.`,
  });
}

/** Başarılı işlem sonrası bakiye eşiğin altına düştüyse → admin paneline UYARI. */
export async function notifyLowBalanceIfNeeded(userId: string): Promise<void> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, creditBalanceUsd: true },
  });
  if (!user) return;
  if (user.creditBalanceUsd > LOW_BALANCE_THRESHOLD_USD) return;

  await createIfNotDuplicate({
    type: "balance_low",
    title: "Bakiye azaldı",
    message: `${user.email} kullanıcısının bakiyesi düşük: $${user.creditBalanceUsd.toFixed(2)}. Yakında işlem yapamayabilir.`,
    userId,
    userEmail: user.email,
  });
}

/**
 * Stok yokluğunda Shopify siparişi iptal/iade EDİLEMEDİ → admin paneline KRİTİK uyarı.
 * Müşterinin parası çekilmiş, ürün gönderilemiyor: elle müdahale edilmezse
 * chargeback ve satıcının Shopify/PayPal hesabında kısıtlama riski.
 */
export async function notifyStockRefundFailed(
  userId: string,
  orderName: string,
  detail: string
): Promise<void> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
  await createIfNotDuplicate({
    type: "shopify_stock_refund_failed",
    title: "Shopify iadesi yapılamadı — stoksuz sipariş",
    message: `${user?.email ?? userId} mağazasındaki ${orderName} siparişi stok yokluğu nedeniyle iade edilmeliydi ama iptal başarısız: ${detail}. Satıcıyla iletişime geçip Shopify panelinden elle iade ettirin.`,
    userId,
    userEmail: user?.email ?? null,
  });
}

/**
 * Karışık sipariş (bir kalem stoksuz, diğerleri gönderilebilir) satıcının süresi
 * dolduğu halde çözülmedi. Tüm siparişi iptal etmek satılabilir ürünleri de
 * kaybettireceği için sistem otomatik iade YAPMADI → elle müdahale gerekli.
 */
export async function notifyStockManualRequired(userId: string, orderName: string): Promise<void> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
  await createIfNotDuplicate({
    type: "shopify_stock_manual_required",
    title: "Stoksuz sipariş elle çözülmeli",
    message: `${user?.email ?? userId} mağazasındaki ${orderName} siparişinde bir ürün stoksuz, diğerleri gönderilebilir. Satıcı 48 saatte karar vermedi; otomatik iade yapılmadı. Satıcıyla iletişime geçip yalnız stoksuz ürünün iadesini Shopify panelinden yaptırın.`,
    userId,
    userEmail: user?.email ?? null,
  });
}

/**
 * Shopify otomatik siparişi (CJ) verilemedi → admin'e KRİTİK uyarı. En olası
 * sebepler: sahibin CJ cüzdanı boş, CJ siparişi reddetti (adres/kargo), ürün kalktı.
 * Müşterinin siparişi beklemede — elle verilmeli ya da sorun giderilmeli.
 */
/**
 * Otomatik siparişte ELLE BAKILMASI gereken durum (para tutarsızlığı, uzun süre
 * belirsiz kalan sipariş, Shopify'a kargo bildirilemedi). "failed" uyarısından ayrı
 * türdür — okunmamış eski bir hata uyarısı bunu gizlemesin.
 */
export async function notifyAutoFulfillAttention(
  userId: string,
  orderName: string,
  detail: string,
  // Para tutarsızlığı gibi kritik durumlar kendi türüyle gelir (tekrarlayan uyarılar gizlemesin)
  kind: "attention" | "charge_missing" = "attention"
): Promise<void> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
  await createIfNotDuplicate({
    type: `shopify_auto_fulfill_${kind}`,
    title: "Shopify otomatik sipariş: elle kontrol gerekli",
    message: `${user?.email ?? userId} mağazasındaki ${orderName} siparişi: ${detail}`,
    userId,
    userEmail: user?.email ?? null,
  });
}

export async function notifyAutoFulfillFailed(userId: string, orderName: string, detail: string): Promise<void> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
  await createIfNotDuplicate({
    type: "shopify_auto_fulfill_failed",
    title: "Shopify otomatik siparişi verilemedi",
    message: `${user?.email ?? userId} mağazasındaki ${orderName} siparişi CJ'den otomatik verilemedi: ${detail}. Bakiye kesildiyse iade edildi. CJ cüzdanını ve siparişi kontrol edin.`,
    userId,
    userEmail: user?.email ?? null,
  });
}

/** Müşterinin eBay mağaza bağlantısı koptu (refresh token ölü) → admin paneline UYARI. */
export async function notifyEbayStoreDisconnected(userId: string, ebayUserId: string): Promise<void> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
  await createIfNotDuplicate({
    type: "ebay_store_disconnected",
    title: "eBay mağaza bağlantısı koptu",
    message: `${user?.email ?? userId} kullanıcısının ${ebayUserId} mağazasının eBay bağlantısı koptu (invalid_grant). Yeni ilanlar gönderilemiyor; müşteri mağazayı yeniden bağlamalı.`,
    userId,
    userEmail: user?.email ?? null,
  });
}
