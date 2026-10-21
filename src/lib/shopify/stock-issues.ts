// Shopify stok sorunu kuralları (saf — dış çağrı yok, testli).
//
// Senaryo: sipariş geldiği anda tedarikçide ürün yok. Para müşteriden çekilmiş,
// ürün gönderilemiyor. Bekleyen sipariş müşteri şikâyetine (chargeback) ve
// Shopify/PayPal hesap kısıtlamasına dönüşür. Kural (sahibin kararı, 2026-10-21):
//   - satıcıya "müşteriyle iletişime geç / çözüldü / iade et" seçenekleri sunulur,
//   - 48 saat içinde seçim yapmazsa sistem siparişi iptal edip OTOMATİK iade eder,
//   - stok bu sürede geri gelirse sorun kendiliğinden kapanır.
// Ayrıca ürün duraklayınca Meta reklamı da durur (stoksuz ürüne reklam parası
// yanmasın), geri gelince yalnız sistemin durdurduğu kampanyalar yeniden açılır.

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export const STOCK_ISSUE_REFUND_AFTER_HOURS = 48;
/** "Müşteriyle iletişime geçtim" denince süre bu kadar uzar (yalnız bir kez). */
export const CONTACTED_EXTENSION_HOURS = 72;
/** Bu kadar gün duraklatılmış kalan Shopify ürünü arşivlenir. */
export const ARCHIVE_PAUSED_AFTER_DAYS = 14;
/** Sistemin durdurduğu Meta kampanyasının işareti. */
export const META_AUTO_PAUSE_REASON = "listing_paused";

/** Otomatik iade sırasını bekleyen (henüz kapanmamış) durumlar. */
export const OPEN_STOCK_ISSUE_STATUSES = ["open", "contacted"] as const;

export type StockIssueAction = "contacted" | "resolved" | "refund";

/** Yalnız "out" stok sorunu sayılır; az stok/bilinmeyen sipariş yine gönderilebilir. */
export function hasOutOfStockItem(stockStatuses: readonly string[]): boolean {
  return stockStatuses.some((s) => s === "out");
}

/**
 * Karışık sipariş: bir kalem stoksuz ama diğer kalemler gönderilebilir (ya da
 * sistem dışı ürün var). Böyle siparişte TÜM siparişi iptal etmek satılabilir
 * ürünleri de kaybettirir → otomatik iade YAPILMAZ, satıcı + admin elle karar verir.
 */
export function isMixedStockOrder(stockStatuses: readonly string[], hasUnlinkedItem: boolean): boolean {
  if (!hasOutOfStockItem(stockStatuses)) return false;
  return hasUnlinkedItem || stockStatuses.some((s) => s !== "out");
}

export function stockIssueDeadline(from: Date): Date {
  return new Date(from.getTime() + STOCK_ISSUE_REFUND_AFTER_HOURS * HOUR_MS);
}

export type StockIssuePlan =
  | { ok: true; needsRefund: boolean; next: { status: string; deadline: Date | null } }
  | { ok: false; error: string };

/** Satıcının seçtiği işlemi doğrular ve yeni durumu hesaplar. */
export function planStockIssueAction(
  current: { status: string | null; deadline: Date | null },
  action: StockIssueAction,
  now: Date
): StockIssuePlan {
  const isOpen = current.status === "open" || current.status === "contacted";
  // manual_required: karışık sipariş, süre doldu ama otomatik iade yapılmadı
  const awaitsSeller = isOpen || current.status === "manual_required";

  if (action === "refund") {
    // refund_failed: önceki iade denemesi patladı — satıcı tekrar deneyebilir
    if (!awaitsSeller && current.status !== "refund_failed") {
      return { ok: false, error: "Bu sipariş için açık stok sorunu yok" };
    }
    return { ok: true, needsRefund: true, next: { status: "refunded", deadline: current.deadline } };
  }

  if (action === "resolved" && awaitsSeller) {
    return { ok: true, needsRefund: false, next: { status: "resolved", deadline: current.deadline } };
  }

  if (!isOpen) return { ok: false, error: "Bu sipariş için açık stok sorunu yok" };

  if (current.status === "contacted") {
    return { ok: false, error: "Süre zaten bir kez uzatıldı" };
  }
  const extended = new Date(now.getTime() + CONTACTED_EXTENSION_HOURS * HOUR_MS);
  const deadline =
    current.deadline && current.deadline.getTime() > extended.getTime() ? current.deadline : extended;
  return { ok: true, needsRefund: false, next: { status: "contacted", deadline } };
}

/**
 * Açık sorun için worker kararı: stok döndü mü, süre doldu mu?
 * Süre dolunca karışık siparişte iade yerine "manual" (satıcı + admin elle karar).
 */
export function decideOpenStockIssue(
  issue: { deadline: Date | null },
  stock: { stillOutOfStock: boolean; mixed: boolean },
  now: Date
): "restocked" | "refund" | "manual" | "wait" {
  if (!stock.stillOutOfStock) return "restocked";
  if (issue.deadline && issue.deadline.getTime() > now.getTime()) return "wait";
  return stock.mixed ? "manual" : "refund";
}

/**
 * Sipariş Shopify'da zaten işlem görmüş mü (kargolanmış / iptal / iade)?
 * Öyleyse sistem iptal-iade YAPMAZ: satıcı ürünü başka yerden bulup göndermiş
 * ya da kendisi iade etmiş olabilir — kargolanan siparişi iptal etmek müşteriyi
 * ve satıcıyı zarara sokar.
 */
export function isOrderAlreadyHandled(state: {
  cancelled: boolean;
  financialStatus: string | null;
  fulfillmentStatus: string | null;
}): boolean {
  if (state.cancelled) return true;
  if (state.financialStatus && ["REFUNDED", "PARTIALLY_REFUNDED", "VOIDED"].includes(state.financialStatus)) {
    return true;
  }
  return state.fulfillmentStatus !== null && state.fulfillmentStatus !== "UNFULFILLED";
}

export function shouldArchivePausedListing(pausedSince: Date | null, now: Date): boolean {
  if (!pausedSince) return false;
  return now.getTime() - pausedSince.getTime() >= ARCHIVE_PAUSED_AFTER_DAYS * DAY_MS;
}

interface CampaignState {
  status: string;
  autoPausedReason: string | null;
}

/** Ürün duraklayınca durdurulacaklar: yalnız şu an harcayan (ACTIVE) kampanyalar. */
export function campaignsToPause<T extends CampaignState>(campaigns: readonly T[]): T[] {
  return campaigns.filter((c) => c.status === "ACTIVE");
}

/** Ürün geri gelince açılacaklar: yalnız SİSTEMİN durdurdukları (elle durdurulana dokunma). */
export function campaignsToResume<T extends CampaignState>(campaigns: readonly T[]): T[] {
  return campaigns.filter((c) => c.status === "PAUSED" && c.autoPausedReason === META_AUTO_PAUSE_REASON);
}
