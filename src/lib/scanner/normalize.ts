// Eklentinin Amazon ürün sayfasından okuduğu HAM metinleri, ScrapingBee yolunun ürettiği
// ScraperResult'a çevirir — stok/fiyat yorumu TEK yerde (scraper.ts) kalsın diye.

import { parseLocaleNumber, parseStock } from "@/lib/scraper";
import type { ScraperResult } from "@/types";

export interface ExtensionStockRaw {
  asin: string;
  title?: string | null;
  imageUrl?: string | null;
  priceText?: string | null;
  availabilityText?: string | null;
  /** "Sepete ekle" / "Şimdi al" var mı (doğrudan buy-box) */
  hasBuyBox: boolean;
  /** Yalnız "diğer satıcılar" seçeneği görünüyor */
  buyingChoicesOnly?: boolean;
  /** Sayfa "bu ürün yok" (404 / köpek sayfası) */
  notFound?: boolean;
  /** Buy-box'ta Prime işareti var mı (eklenti product.js'in prime sinyalleri) */
  isPrime?: boolean;
}

export function normalizeExtensionStock(raw: ExtensionStockRaw): ScraperResult {
  const priceNum = raw.priceText ? parseLocaleNumber(raw.priceText.replace(/[^\d.,]/g, "")) : null;
  const price = priceNum !== null && Number.isFinite(priceNum) && priceNum > 0 ? priceNum : null;
  let { stockStatus, stockQty } = raw.notFound ? { stockStatus: "out" as const, stockQty: null } : parseStock(raw.availabilityText);

  // Buy-box yoksa ve fiyat da yoksa güvenilir tedarik edemeyiz → out (oversell koruması)
  if (!raw.hasBuyBox && price === null && stockStatus !== "out") {
    stockStatus = raw.buyingChoicesOnly || raw.availabilityText ? "out" : "unknown";
    stockQty = null;
  }
  // Metin yok ama buy-box + fiyat var → stokta
  if (stockStatus === "unknown" && raw.hasBuyBox && price !== null) stockStatus = "in_stock";
  // Stokta görünüyor ama fiyat yok → güvenilmez
  if (price === null && stockStatus === "in_stock") stockStatus = "unknown";

  return {
    asin: raw.asin,
    title: (raw.title ?? "").trim(),
    imageUrl: raw.imageUrl ?? null,
    price,
    stockStatus,
    stockQty,
    // Yalnız eklenti bildirdiyse ekle (bilinmeyen = alan yok → DB'deki değer korunur)
    ...(typeof raw.isPrime === "boolean" ? { isPrime: raw.isPrime } : {}),
  };
}
