// Rakip eBay ilanı ipuçları — DepotProduct.competitor* alanlarından, ilan üretimi için.
//
// Radar, rakip eBay ilanının başlığını / kategori yolunu / item specifics'ini depoya yollar
// (src/lib/depot-intake.ts). Bunlar eBay ALICILARININ kullandığı kelimelerdir:
//   - başlık: arama kelimeleri için anahtar kelime REFERANSI (birebir kopyalanmaz)
//   - kategori önerisi: önce rakip başlığıyla sorgulanır (bkz. taxonomy.categoryQueries)
//   - item specifics: marka/model/renk/beden/malzeme güvenilir ipucu olarak tohumlanır
// Amazon görseli DEĞİL; hiçbir değer uydurulmaz. MPN/UPC yalnız geçerliyse kullanılır.
//
// Ürünle ilişki: Product ↔ DepotProduct arasında FK yok; ortak anahtar ASIN (ikisinde de unique).
// Toplu yollar loadCompetitorHints ile TEK sorguda (parçalı IN) okur — N+1 yok.

import { prisma } from "@/lib/prisma";
import { chunk, DB_CHUNK } from "@/lib/batch";
import { normalizeCompetitorAspects, type CompetitorAspects } from "@/lib/depot-intake";

export interface CompetitorHints {
  itemId: string | null;
  title: string | null;
  categoryPath: string | null;
  aspects: CompetitorAspects;
}

/** Marka/MPN yerine geçen "yok" ifadeleri — gerçek değer sayılmaz. */
const PLACEHOLDER_VALUE = /^(unbranded|generic|no brand|non-?brand|brand ?less|n\/?a|none|unknown|does not apply|not applicable|not specified|-+|\?+)$/i;

/** Gerçek (yer tutucu olmayan) değer ya da null (saf). */
export function realValue(v: string | null | undefined): string | null {
  const t = (v ?? "").trim();
  if (!t || PLACEHOLDER_VALUE.test(t)) return null;
  return t;
}

/** GTIN (UPC-A 12 / EAN-13 / EAN-8 / GTIN-14) kontrol basamağı doğrulaması (saf). */
export function isValidGtin(code: string): boolean {
  if (!/^\d+$/.test(code) || ![8, 12, 13, 14].includes(code.length)) return false;
  const digits = code.split("").map(Number);
  const check = digits.pop() as number;
  let sum = 0;
  // Sağdan sola: 1. rakam ×3, 2. ×1, …
  for (let i = digits.length - 1, w = 3; i >= 0; i--, w = w === 3 ? 1 : 3) sum += digits[i] * w;
  return (10 - (sum % 10)) % 10 === check;
}

/** Prompt'a/gövdeye girecek rakip metnini temizler: kontrol karakteri/satır sonu atılır, kısaltılır (saf). */
export function sanitizeHintText(text: string | null | undefined, max: number): string | null {
  const t = (text ?? "")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/["`]+/g, "'")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, max)
    .trim();
  return t || null;
}

interface DepotCompetitorRow {
  competitorItemId?: string | null;
  competitorTitle?: string | null;
  competitorCategoryPath?: string | null;
  competitorAspects?: unknown;
}

/** DB satırından ipucu nesnesi; hiç ipucu yoksa null (saf). */
export function toCompetitorHints(row: DepotCompetitorRow | null | undefined): CompetitorHints | null {
  if (!row) return null;
  const hints: CompetitorHints = {
    itemId: row.competitorItemId ?? null,
    title: sanitizeHintText(row.competitorTitle, 200),
    categoryPath: sanitizeHintText(row.competitorCategoryPath, 300),
    aspects: normalizeCompetitorAspects(row.competitorAspects) ?? {},
  };
  const hasAny = hints.title || hints.categoryPath || Object.keys(hints.aspects).length > 0;
  return hasAny ? hints : null;
}

export interface TrustedIdentifiers {
  brand: string | null;
  mpn: string | null;
  upc: string | null;
}

/** Ürünün KENDİ Amazon ayrıntıları (yalnız UPC/MPN okunur; amazon-details.ts AmazonDetails ile uyumlu). */
export interface OwnProductIds {
  specs: Record<string, string>;
}

const OWN_MPN_KEYS = ["Mfr Part Number", "Manufacturer Part Number", "Part Number"];
const MPN_MAX = 65;

/** Ürünün kendi UPC'si: boşlukla/virgülle ayrılmış değerlerden ilk GEÇERLİ GTIN (saf). */
function ownUpc(own: OwnProductIds | null | undefined): string | null {
  const raw = own?.specs.UPC ?? "";
  for (const token of raw.split(/[\s,;]+/)) {
    const code = token.replace(/-/g, "");
    if (isValidGtin(code)) return code;
  }
  return null;
}

function ownMpn(own: OwnProductIds | null | undefined): string | null {
  for (const key of OWN_MPN_KEYS) {
    const v = realValue(own?.specs[key]);
    if (v && v.length <= MPN_MAX && !isValidGtin(v)) return v;
  }
  return null;
}

/**
 * Üst düzey product.brand/mpn/upc için GERÇEK değerler (saf). Marka: önce Amazon'dan okunan,
 * yoksa rakip marka (yer tutucu "Unbranded/Generic" sayılmaz). UPC/MPN: önce ürünün KENDİ Amazon
 * değeri (UPC geçerli GTIN ise; MPN yalnız marka biliniyorsa), yoksa rakip ipucu (UPC yine geçerli
 * GTIN olmalı). Hiçbiri uydurulmaz — bilinmiyorsa null (çağıran alanı HİÇ göndermez).
 */
export function trustedIdentifiers(
  amazonBrand: string | null | undefined,
  hints: CompetitorHints | null,
  own?: OwnProductIds | null
): TrustedIdentifiers {
  const upcRaw = realValue(hints?.aspects.upc)?.replace(/[\s-]/g, "") ?? null;
  const brand = realValue(amazonBrand) ?? realValue(hints?.aspects.brand);
  const hintMpn = realValue(hints?.aspects.mpn);
  return {
    brand,
    mpn: (brand ? ownMpn(own) : null) ?? (hintMpn && !isValidGtin(hintMpn) ? hintMpn : null),
    upc: ownUpc(own) ?? (upcRaw && isValidGtin(upcRaw) ? upcRaw : null),
  };
}

/**
 * Inventory API product gövdesine eklenecek ÜST DÜZEY kimlik alanları (saf). Yalnız bilinen,
 * gerçek değerler gider; bilinmeyen alan HİÇ gönderilmez ("Does Not Apply" aspect tarafında).
 * İSTİSNA: eBay marka+MPN'yi ÇİFT sayar (BrandMPN, hata 25002) — marka var MPN yoksa eBay'in
 * kendi kuralıyla mpn "Does Not Apply" gider; marka yoksa MPN tek başına gönderilmez (eksik çift).
 */
export function identifierFields(ids: TrustedIdentifiers): { brand?: string; mpn?: string; upc?: string[] } {
  return {
    ...(ids.brand ? { brand: ids.brand, mpn: ids.mpn ?? "Does Not Apply" } : {}),
    ...(ids.upc ? { upc: [ids.upc] } : {}),
  };
}

/** Rakip ipucu → kategori aspect adı (finalizeAspects bilinmeyen/izinsiz değeri zaten eler). */
const ASPECT_NAME_BY_KEY: Record<string, string> = {
  brand: "Brand",
  mpn: "MPN",
  model: "Model",
  size: "Size",
  color: "Color",
  material: "Material",
  upc: "UPC",
};

/** Model barkodu MPN kutusuna yazabiliyor; eBay bunu reddeder (25002) → "Does Not Apply" (saf, kayıtlı metne de uygulanır). */
export function dropBarcodeMpn(aspects: Record<string, string[]>): Record<string, string[]> {
  return Object.fromEntries(
    Object.entries(aspects).map(([name, values]) =>
      name.toLowerCase() === "mpn" && values.some((v) => isValidGtin(v.trim())) ? [name, ["Does Not Apply"]] : [name, values]
    )
  );
}

/** Tohum aspect'ler: {AspectAdı: [değer]} — yer tutucular ve geçersiz UPC hariç (saf). */
export function seedAspectsFromHints(hints: CompetitorHints | null, brand: string | null): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  if (!hints) return out;
  const ids = trustedIdentifiers(brand, hints);
  for (const [key, value] of Object.entries(hints.aspects)) {
    if (key === "brand" || key === "mpn" || key === "upc") continue;
    const v = realValue(value);
    if (v) out[ASPECT_NAME_BY_KEY[key]] = [v];
  }
  if (ids.brand) out.Brand = [ids.brand];
  if (ids.mpn) out.MPN = [ids.mpn];
  if (ids.upc) out.UPC = [ids.upc];
  return out;
}

/**
 * Tohum + model aspect'leri birleştirir (saf): model DOLU değer verdiyse o kazanır; boş/eksikse tohum kalır.
 * Ad karşılaştırması büyük/küçük harfe duyarsız.
 */
export function mergeSeedAspects(
  seed: Record<string, string[]>,
  proposed: Record<string, string | string[]>
): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = { ...proposed };
  const lowerKeys = new Set(Object.keys(proposed).filter((k) => hasContent(proposed[k])).map((k) => k.toLowerCase()));
  for (const [name, values] of Object.entries(seed)) {
    if (!lowerKeys.has(name.toLowerCase())) {
      // Aynı adın boş/farklı yazımlı model girdisi tohumu ezmesin
      for (const k of Object.keys(out)) if (k.toLowerCase() === name.toLowerCase()) delete out[k];
      out[name] = values;
    }
  }
  return out;
}

function hasContent(v: string | string[]): boolean {
  return (Array.isArray(v) ? v : [v]).some((x) => String(x).trim().length > 0);
}

/** Başlıktan "yabancı" markayı (rakibin markası; bizim ürünün markası DEĞİL) siler (saf). */
export function stripForeignBrand(title: string, foreignBrand: string | null, ownBrand: string | null): string {
  const foreign = realValue(foreignBrand);
  if (!foreign) return title;
  if (ownBrand && ownBrand.trim().toLowerCase() === foreign.toLowerCase()) return title;
  const escaped = foreign.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return title
    .replace(new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "giu"), "$1")
    .replace(/\s{2,}/g, " ")
    .trim();
}

const HINT_SELECT = {
  asin: true,
  competitorItemId: true,
  competitorTitle: true,
  competitorCategoryPath: true,
  competitorAspects: true,
} as const;

/**
 * ASIN listesi için rakip ipuçları — parçalı IN ile TOPLU okur (N+1 yok). Depoda olmayan /
 * ipucu taşımayan ASIN haritada yer almaz. `market`: ürünün Amazon pazarı — depo ülke bazlıdır,
 * aynı ASIN başka ülkenin satırı (başka rakip ilanı) ipucu olarak GELMEZ.
 */
export async function loadCompetitorHints(asins: string[], market: string): Promise<Map<string, CompetitorHints>> {
  const out = new Map<string, CompetitorHints>();
  const unique = Array.from(new Set(asins.filter(Boolean)));
  for (const part of chunk(unique, DB_CHUNK)) {
    const rows = await prisma.depotProduct.findMany({ where: { asin: { in: part }, amazonMarket: market }, select: HINT_SELECT });
    for (const row of rows) {
      const hints = toCompetitorHints(row);
      if (hints) out.set(row.asin, hints);
    }
  }
  return out;
}

/** Tek ASIN için (tek ilan yayını yolu); hata ilanı BOZMAZ — ipucu yoksa null. */
export async function loadCompetitorHintsFor(asin: string, market: string): Promise<CompetitorHints | null> {
  try {
    return (await loadCompetitorHints([asin], market)).get(asin) ?? null;
  } catch (err) {
    console.warn(`[ebay/competitor-hints] ${asin} okunamadı:`, err instanceof Error ? err.message : err);
    return null;
  }
}
