// CJ Dropshipping — saf kurallar (dış çağrı yok, testli).
//
// CJ, Shopify kanalının otomatik tedarikçisidir: resmi API ile gerçek depo stoğu
// (ABD + Çin), kargo ücreti ve otomatik sipariş verir. AliExpress yedekte kalır.
import { calculateShopifyPrice } from "@/lib/shopify/pricing";

/** Bu adedin altı "az stok" sayılır (sık kontrol + satıcı uyarısı). */
export const CJ_LOW_STOCK_QTY = 10;
/** İkisi de stoktayken CJ, AliExpress'ten en fazla bu oranda pahalıysa yine tercih edilir
 *  (otomatik sipariş + güvenilir stok + ABD deposu hızı bu farka değer). */
export const CJ_PREFERENCE_TOLERANCE = 0.1;
/** AliExpress tükenince CJ'ye geçiş satış fiyatını en fazla bu oranda artırabilir;
 *  fazlası müşteri kaybettirir → ürün durur (sahibin kuralı: kâr/fiyat bozuluyorsa geçme). */
export const SOURCE_SWITCH_MAX_PRICE_RISE = 0.25;

/** CJ iki zarf kullanır: {code:200,result:true} ve sourcing uçlarında {code:0,success:true}. */
export function isCjSuccess(body: unknown): boolean {
  if (!body || typeof body !== "object") return false;
  const b = body as { result?: unknown; success?: unknown };
  return b.result === true || b.success === true;
}

export type SourcingOutcome = "found" | "failed" | "pending";

export function mapSourcingStatus(sourceStatus: string | null | undefined): SourcingOutcome {
  if (sourceStatus === "3") return "found";
  if (sourceStatus === "5") return "failed";
  return "pending";
}

interface InventoryByPidData {
  variantInventories?: Array<{
    vid?: string;
    inventory?: Array<{ countryCode?: string; totalInventory?: number }>;
  }>;
}

/** getInventoryByPid yanıtından bir varyantın depo ülkesi → adet haritası. */
export function variantStockByCountry(data: InventoryByPidData | null | undefined, vid: string): Record<string, number> {
  const variant = data?.variantInventories?.find((v) => v.vid === vid);
  const out: Record<string, number> = {};
  for (const inv of variant?.inventory ?? []) {
    if (!inv.countryCode) continue;
    const qty = Number(inv.totalInventory);
    out[inv.countryCode] = (out[inv.countryCode] ?? 0) + (Number.isFinite(qty) && qty > 0 ? qty : 0);
  }
  return out;
}

/** Bu adetten az stoklu depo, daha bol stoklu depo varken tercih edilmez. */
export const MIN_PREFERRED_WAREHOUSE_QTY = 3;

/**
 * Gönderim deposu adayları (sıralı): stoklu depolar; önce yeterli stoklu olanlar,
 * kendi içinde hedef ülke (ABD — 2-5 gün) > Çin > diğer. Çağıran sırayla kargo
 * seçeneği olan ilk depoyu kullanır (ABD'de 1 adet varken Çin'deki 500 adet
 * yüzünden ürün "az stok" sayılıp satıştan düşmesin).
 */
export function shipFromCandidates(
  stock: Record<string, number>,
  destination = "US"
): Array<{ country: string; qty: number }> {
  const order = [destination, "CN", ...Object.keys(stock).filter((c) => c !== destination && c !== "CN")];
  const withStock = order.map((country) => ({ country, qty: stock[country] ?? 0 })).filter((c) => c.qty > 0);
  return [
    ...withStock.filter((c) => c.qty >= MIN_PREFERRED_WAREHOUSE_QTY),
    ...withStock.filter((c) => c.qty < MIN_PREFERRED_WAREHOUSE_QTY),
  ];
}

export interface FreightOption {
  logisticName?: string;
  logisticPrice?: number;
  logisticAging?: string;
}

/** Bundan uzun süren kargo (üst sınır, gün) varsa ve daha hızlısı da varsa seçilmez. */
export const MAX_PREFERRED_DELIVERY_DAYS = 20;

/** "7-12" → 12, "15" → 15; okunamazsa null. */
export function maxDeliveryDays(aging: string | null | undefined): number | null {
  const nums = (aging ?? "").match(/\d+/g)?.map(Number) ?? [];
  return nums.length > 0 ? Math.max(...nums) : null;
}

/**
 * En ucuz kargo — ama 20 günden hızlı bir seçenek varsa yalnız onlar arasından
 * (ABD müşterisine 30-60 günlük kargo şikâyet/iade demektir).
 */
export function pickCheapestFreight(
  options: readonly FreightOption[]
): { logisticName: string; priceUsd: number; aging: string | null } | null {
  const valid = options.filter((o) => {
    const price = Number(o.logisticPrice);
    return Boolean(o.logisticName) && Number.isFinite(price) && price >= 0;
  });
  const fast = valid.filter((o) => {
    const days = maxDeliveryDays(o.logisticAging);
    return days !== null && days <= MAX_PREFERRED_DELIVERY_DAYS;
  });
  let best: { logisticName: string; priceUsd: number; aging: string | null } | null = null;
  for (const o of fast.length > 0 ? fast : valid) {
    const price = Number(o.logisticPrice);
    if (!best || price < best.priceUsd) best = { logisticName: o.logisticName as string, priceUsd: price, aging: o.logisticAging ?? null };
  }
  return best;
}

export function stockStatusFromQty(qty: number): "in_stock" | "low" | "out" {
  if (qty <= 0) return "out";
  return qty < CJ_LOW_STOCK_QTY ? "low" : "in_stock";
}

interface CjVariant {
  vid: string;
  variantSku?: string | null;
}

/** Sourcing sonucu SKU (ya da vid) ile varyantı bulur; SKU yoksa tek varyantlı üründe onu döner. */
export function findVariant<T extends CjVariant>(
  variants: readonly T[],
  key: { vid?: string | null; sku?: string | null }
): T | null {
  if (key.vid) return variants.find((v) => v.vid === key.vid) ?? null;
  if (key.sku) return variants.find((v) => v.variantSku === key.sku) ?? null;
  return variants.length === 1 ? variants[0] : null;
}

type ShopifySource =
  | { source: "cj"; supplierId: string; totalCostUsd: number }
  | { source: "aliexpress"; supplierId: null; totalCostUsd: number }
  | { source: "none"; supplierId: null; totalCostUsd: null; reason: "out_of_stock" | "price_rise" };

/**
 * Shopify kanalında ürün hangi tedarikçiden karşılanacak?
 *  - İkisi de satılabilirse: CJ, AliExpress'ten en fazla %10 pahalıysa CJ (otomatik sipariş).
 *  - AliExpress satılamıyorsa: CJ stoktaysa CJ'ye geç — ama satış fiyatını %25'ten fazla
 *    artıracaksa geçme (ürün durur).
 *  - Hiçbiri yoksa ürün durur.
 * listingQty: vitrine konacak adet (0 = satılamaz; determineAmazonQty ile aynı kural).
 * totalCostUsd = ürün + ABD'ye kargo.
 */
export function chooseShopifySource(
  ali: { listingQty: number; totalCostUsd: number },
  cj: { supplierId: string; listingQty: number; totalCostUsd: number } | null,
  currentSalePrice: number | null,
  /** Mevcut fiyatın hesaplandığı gerçek reklam maliyeti — yeni fiyat AYNI temelle kıyaslanır */
  currentRealAdCostUsd: number | null = null
): ShopifySource {
  const aliSellable = ali.listingQty > 0;
  const cjSellable = cj !== null && cj.listingQty > 0;

  if (aliSellable && cjSellable && cj.totalCostUsd <= ali.totalCostUsd * (1 + CJ_PREFERENCE_TOLERANCE)) {
    return { source: "cj", supplierId: cj.supplierId, totalCostUsd: cj.totalCostUsd };
  }
  if (aliSellable) return { source: "aliexpress", supplierId: null, totalCostUsd: ali.totalCostUsd };
  if (!cjSellable) return { source: "none", supplierId: null, totalCostUsd: null, reason: "out_of_stock" };

  if (currentSalePrice !== null && currentSalePrice > 0) {
    const newPrice = calculateShopifyPrice(cj.totalCostUsd, 0, { realAdCostUsd: currentRealAdCostUsd }).salePrice;
    if (newPrice > currentSalePrice * (1 + SOURCE_SWITCH_MAX_PRICE_RISE)) {
      return { source: "none", supplierId: null, totalCostUsd: null, reason: "price_rise" };
    }
  }
  return { source: "cj", supplierId: cj.supplierId, totalCostUsd: cj.totalCostUsd };
}

/** Satılabilir CJ seçenekleri arasında toplam maliyeti en düşük olan (yoksa null). */
/** CJ verisi bundan eskiyse / son tazeleme hata verdiyse güvenilmez → satılabilir sayılmaz. */
export const CJ_STOCK_MAX_AGE_MS = 12 * 60 * 60 * 1000;

export function isCjDataFresh(lastCheckedAt: Date | null, lastError: string | null, now: Date): boolean {
  if (!lastCheckedAt || lastError) return false;
  return now.getTime() - lastCheckedAt.getTime() <= CJ_STOCK_MAX_AGE_MS;
}

export function pickBestCjSupplier<T extends { listingQty: number; totalCostUsd: number }>(
  suppliers: readonly T[]
): T | null {
  let best: T | null = null;
  for (const s of suppliers) {
    if (s.listingQty <= 0 || !Number.isFinite(s.totalCostUsd)) continue;
    if (!best || s.totalCostUsd < best.totalCostUsd) best = s;
  }
  return best;
}
