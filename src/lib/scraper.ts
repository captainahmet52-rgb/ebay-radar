// Amazon metin ayrıştırma yardımcıları (fiyat sayısı + çok-dilli stok ifadesi).
// Veri kaynağı VDS eklentileridir (bkz. scanner/normalize.ts, scanner/live-product.ts); burada ağ yok.
import type { StockStatus } from "@/types";

/** "1,234.56" (US) ve "1.234,56" (AB/TR) formatlarını doğru okur. */
export function parseLocaleNumber(text: string): number | null {
  const m = String(text).match(/[\d.,]+/);
  if (!m) return null;
  let r = m[0];
  const dot = r.lastIndexOf(".");
  const comma = r.lastIndexOf(",");
  if (dot >= 0 && comma >= 0) {
    const dec = dot > comma ? "." : ",";
    const thou = dec === "." ? "," : ".";
    r = r.split(thou).join("");
    if (dec === ",") r = r.replace(",", ".");
  } else if (comma >= 0) {
    // Son virgülden sonra 3 hane → binlik ayraç (1,500→1500). 1-2 hane → ondalık
    // (1,5→1.5 ve 1,50→1.50). Tek-ondalığı yanlış 10x yapmamak için kritik.
    r = r.length - comma - 1 === 3 ? r.replace(/,/g, "") : r.replace(",", ".");
  } else if (dot >= 0) {
    // Son noktadan sonra 3 hane → binlik ayraç (1.500→1500). 1-2 hane → ondalık (1.5/1.50, dokunma).
    if (r.length - dot - 1 === 3) r = r.replace(/\./g, "");
  }
  const v = parseFloat(r);
  return Number.isFinite(v) && v > 0 ? v : null;
}

// ── Çok-dilli stok ifadeleri (US/UK/TR/DE/FR/IT/ES/CA) ──
const OUT_OF_STOCK_PATTERNS = [
  "unavailable", "out of stock", "currently unavailable", "not available", "sold out",
  "mevcut değil", "stokta yok", "tükendi", "satışta değil",
  "nicht verfügbar", "nicht auf lager", "ausverkauft", "derzeit nicht",
  "indisponible", "rupture de stock", "épuisé",
  "non disponibile", "esaurito",
  "no disponible", "agotado",
];
const IN_STOCK_PATTERNS = [
  "in stock", "available", "ships", "usually ships",
  "stokta", "mevcut", "kargoya",
  "auf lager", "verfügbar", "lieferbar",
  "en stock", "disponible", "expédié",
  "disponibile",
];
// "Sadece N adet kaldı" tüm dillerde
const ONLY_N_PATTERNS = [
  /only\s+(\d+)\s+left/i,
  /(\d+)\s+left\s+in\s+stock/i,
  /son\s+(\d+)\s+adet/i,
  /sadece\s+(\d+)\s+adet/i,
  /stokta\s+(\d+)\s+adet/i,
  /nur\s+noch\s+(\d+)/i,
  /(?:ne\s+reste\s+plus\s+que|plus\s+que)\s+(\d+)/i,
  /(?:solo|quedan)\D{0,12}(\d+)/i,
  /(?:solo|ancora)\s+(\d+)/i,
];

export function parseStock(availability: string | null | undefined): {
  stockStatus: StockStatus;
  stockQty: number | null;
} {
  if (!availability || availability.trim() === "") {
    return { stockStatus: "unknown", stockQty: null };
  }
  const text = availability.toLowerCase().trim();

  // 1. Tükendi
  if (OUT_OF_STOCK_PATTERNS.some((p) => text.includes(p))) {
    return { stockStatus: "out", stockQty: null };
  }
  // 2. "Sadece N adet"
  for (const re of ONLY_N_PATTERNS) {
    const m = text.match(re);
    if (m) {
      const qty = parseInt(m[1], 10);
      if (Number.isFinite(qty)) return { stockStatus: "low", stockQty: qty };
    }
  }
  // 3. Stokta
  if (IN_STOCK_PATTERNS.some((p) => text.includes(p))) {
    return { stockStatus: "in_stock", stockQty: null };
  }
  // 4. Tanımsız → güvenli taraf
  console.warn(`[scraper] Bilinmeyen stok metni, unknown: "${availability}"`);
  return { stockStatus: "unknown", stockQty: null };
}
