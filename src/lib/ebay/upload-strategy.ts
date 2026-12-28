// Mağaza profili + yükleme stratejisi — SAF fonksiyonlar (ağ/DB yok; testleri tests/upload-strategy.test.ts).
//
// Konular: eBay satış fiyatı bandı → Amazon maliyet aralığı, fiyat stratejisi sıralaması,
// otomatik günlük artış, tema (öncelikli kelime) ve profil doğrulama şeması.

import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { calculateEbayPrice } from "@/lib/repricer";
import type { EbayMarketplace } from "@/lib/ebay-markets";
import type { MarginTier } from "@/lib/margin-tiers";

// ─── Sabitler ────────────────────────────────────────────────────────────────

/** Bir mağaza profiline en fazla bu kadar kategori seçilir. */
export const MAX_UPLOAD_CATEGORIES = 5;
/** Tema önceliği bu kadar gün sürer. */
export const PRIORITY_DAYS = 7;
/** Otomatik artışta mutlak günlük tavan. */
export const AUTO_INCREASE_HARD_CAP = 500;
/** Seçili kategori bu sayının altına düşerse sayfa uyarı gösterir. */
export const LOW_CATEGORY_STOCK = 50;
/** Tema anahtar kelimesi azami uzunluk. */
export const MAX_KEYWORD_LENGTH = 40;
/** Toplu onay/ret isteği başına azami ilan. */
export const MAX_APPROVAL_BATCH = 200;

export type PriceStrategy = "cheap" | "mixed" | "expensive";
export type ApprovalMode = "auto" | "manual";
export type IncreaseMode = "add" | "multiply";

export interface PriceBand {
  id: string;
  label: string;
  min: number;
  /** null = üst sınır yok (ör. "$60+") */
  max: number | null;
}

/** Hazır eBay SATIŞ fiyatı bantları (alıcının gördüğü fiyat). */
export const EBAY_PRICE_BANDS: readonly PriceBand[] = [
  { id: "5-10", label: "$5 – $10", min: 5, max: 10 },
  { id: "10-15", label: "$10 – $15", min: 10, max: 15 },
  { id: "15-25", label: "$15 – $25", min: 15, max: 25 },
  { id: "25-40", label: "$25 – $40", min: 25, max: 40 },
  { id: "40-60", label: "$40 – $60", min: 40, max: 60 },
  { id: "60+", label: "$60 ve üzeri", min: 60, max: null },
];

/** Mevsim/tema hızlı seçimleri: arayüz etiketi (TR) + aranan İngilizce kelime. */
export const THEME_CHIPS: readonly { label: string; keyword: string }[] = [
  { label: "Noel", keyword: "Christmas" },
  { label: "Sevgililer Günü", keyword: "Valentine" },
  { label: "Paskalya", keyword: "Easter" },
  { label: "Cadılar Bayramı", keyword: "Halloween" },
  { label: "Anneler Günü", keyword: "Mother's Day" },
];

export const STRATEGY_LABEL_TR: Record<PriceStrategy, string> = {
  cheap: "Önce ucuz ürünler",
  mixed: "Karışık (en iyi skor önce)",
  expensive: "Önce pahalı ürünler",
};

// ─── Fiyat: Amazon maliyeti ↔ eBay satış fiyatı ───────────────────────────────

/** Gerçek fiyat motorunun (repricer.calculateEbayPrice) girdileri — kur dahil. */
export interface PricingParams {
  marketplace: EbayMarketplace;
  /** Ürün komisyonu (DepotProduct.ebayFeeRate; varsayılan 0.136). */
  commission: number;
  /** 0–1 arası kâr marjı (kullanıcının uploadProfitMarginPct / 100). */
  margin: number;
  /** Satış toplamına oranlı ek ücretler (uluslararası + kur + çapraz). */
  extraRate: number;
  /** Kaynak maliyete eklenen sabit tutar (kaynak para biriminde). */
  extraSourceFixed: number;
  /** 1 kaynak para birimi = kaç eBay para birimi. */
  ebayPerSource: number;
  marginTiers?: MarginTier[] | null;
  minProfit?: number;
}

/**
 * Amazon fiyatından alıcının göreceği eBay fiyatı — repricer ile AYNI formül.
 * Komisyon+marj ≥ 1 gibi geçersiz bir durumda null döner (fırlatmaz).
 */
export function ebayPriceForAmazon(amazonPrice: number, p: PricingParams): number | null {
  if (!Number.isFinite(amazonPrice) || amazonPrice < 0) return null;
  try {
    const cost = (amazonPrice + p.extraSourceFixed) * p.ebayPerSource;
    const tier = p.marginTiers?.find((item) => item.upTo === null || amazonPrice <= item.upTo);
    const margin = tier ? tier.marginPct / 100 : p.margin;
    return calculateEbayPrice(cost, p.commission, margin, p.marketplace, p.extraRate, p.minProfit).ebayPrice;
  } catch {
    return null;
  }
}

const SEARCH_MAX_AMAZON = 1_000_000;
const SEARCH_ITERATIONS = 50;

/** price(a) ≥ target (strict=false) / > target (strict=true) olan en küçük a (monoton fiyat). */
function smallestAmazonReaching(target: number, p: PricingParams, strict: boolean): number | null {
  const reaches = (a: number): boolean | null => {
    const price = ebayPriceForAmazon(a, p);
    if (price === null) return null;
    return strict ? price > target : price >= target;
  };
  if (reaches(0) === null) return null;
  if (reaches(0)) return 0;
  let lo = 0;
  let hi = 1;
  while (hi < SEARCH_MAX_AMAZON && reaches(hi) === false) {
    lo = hi;
    hi *= 2;
  }
  if (reaches(hi) !== true) return SEARCH_MAX_AMAZON;
  for (let i = 0; i < SEARCH_ITERATIONS; i++) {
    const mid = (lo + hi) / 2;
    if (reaches(mid)) hi = mid;
    else lo = mid;
  }
  return hi;
}

export interface AmazonRange {
  /** null = alt sınır yok */
  minAmazon: number | null;
  /** null = üst sınır yok */
  maxAmazon: number | null;
}

/**
 * eBay satış fiyatı aralığını (alıcı fiyatı) Amazon maliyet aralığına çevirir.
 * Fiyat fonksiyonu monoton olduğundan ikili aramayla TERS çözülür; böylece depo sorgusu
 * `amazonPrice BETWEEN` ile (indeks dostu) filtrelenir. `slack` aralığı yüzde olarak
 * genişletir (ürün başına komisyon farkları için; kesin süzme ayrıca ebayPriceForAmazon ile yapılır).
 */
export function amazonRangeForEbayBand(
  ebayMin: number | null,
  ebayMax: number | null,
  p: PricingParams,
  slack = 0
): AmazonRange {
  if (p.marginTiers?.length) {
    const margins = p.marginTiers.map((tier) => tier.marginPct / 100);
    const widest = { ...p, marginTiers: null, margin: Math.max(...margins) };
    const widestMax = { ...p, marginTiers: null, margin: Math.min(...margins) };
    const low = amazonRangeForEbayBand(ebayMin, null, widest, slack).minAmazon;
    const high = amazonRangeForEbayBand(null, ebayMax, widestMax, slack).maxAmazon;
    return { minAmazon: low, maxAmazon: high };
  }
  let minAmazon: number | null = null;
  let maxAmazon: number | null = null;
  if (ebayMin !== null && ebayMin > 0) {
    const a = smallestAmazonReaching(ebayMin, p, false);
    minAmazon = a === null ? null : round2(a * (1 - slack));
  }
  if (ebayMax !== null && ebayMax > 0) {
    const a = smallestAmazonReaching(ebayMax, p, true);
    maxAmazon = a === null ? null : round2(a * (1 + slack));
  }
  return { minAmazon, maxAmazon };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Ürünün eBay satış fiyatı [min,max] bandında mı? (null sınır = açık uç) */
export function isInEbayBand(price: number | null, min: number | null, max: number | null): boolean {
  if (price === null) return false;
  if (min !== null && price < min) return false;
  if (max !== null && price > max) return false;
  return true;
}

/** Arayüzde gösterilen fiyat formülü metni — gerçek motorla aynı bileşenler. */
export function pricingFormulaTr(p: PricingParams): string {
  const m = p.marketplace;
  const pct = (n: number) => `%${(Math.round(n * 1000) / 10).toLocaleString("tr-TR")}`;
  const feeRate = p.commission > 0 ? p.commission : m.defaultFvfRate;
  const fees = (feeRate + m.regulatoryFeeRate) * (1 + m.feeVatRate) + p.extraRate;
  const fixed = `${m.symbol}${m.perOrderFeeLow.toLocaleString("tr-TR")}–${m.perOrderFeeHigh.toLocaleString("tr-TR")}`;
  return (
    `eBay fiyatı = (Amazon maliyeti + sipariş başı sabit ücret ${fixed}) ÷ (1 − eBay ücretleri ${pct(fees)} − kâr marjı ${pct(p.margin)}). ` +
    "Komisyon kategoriye göre birkaç kuruş oynayabilir."
  ) + (p.marginTiers?.length ? " Kademeli marj uygulanır." : "")
    + ((p.minProfit ?? 0) > 0 ? ` Satış başına en az ${m.symbol}${p.minProfit} net kâr korunur.` : "");
}

// ─── Fiyat stratejisi sıralaması ──────────────────────────────────────────────

/** Depo adaylarının sıralaması: ucuz önce / karışık (rankScore: son 30 günde en çok satan) / pahalı önce. */
export function depotOrderBy(strategy: PriceStrategy): Prisma.DepotProductOrderByWithRelationInput[] {
  if (strategy === "cheap") return [{ amazonPrice: "asc" }, { rankScore: "desc" }, { createdAt: "desc" }];
  if (strategy === "expensive") return [{ amazonPrice: "desc" }, { rankScore: "desc" }, { createdAt: "desc" }];
  return [{ rankScore: "desc" }, { createdAt: "desc" }];
}

/** Tutar limiti bağlayıcıysa gösterilen strateji ipucu (saf). */
export function strategyHintTr(strategy: PriceStrategy, amountBinds: boolean): string | null {
  if (!amountBinds) return null;
  if (strategy === "cheap") return "Tutar limitin önce doluyor — ucuz ürün stratejisi seni doğru yönde tutuyor.";
  return "Tutar limitin adet limitinden önce doluyor: ucuz ürünlerle daha fazla ilan açabilirsin.";
}

// ─── Tema (öncelikli anahtar kelime) ──────────────────────────────────────────

/** Öncelik hâlâ geçerli mi? */
export function isPriorityActive(
  keyword: string | null | undefined,
  until: Date | null | undefined,
  now: Date = new Date()
): boolean {
  return Boolean(keyword && keyword.trim() && until && until.getTime() > now.getTime());
}

/** Öncelik bitiş tarihi: şimdi + 7 gün. */
export function priorityUntilFrom(now: Date = new Date()): Date {
  return new Date(now.getTime() + PRIORITY_DAYS * 24 * 3600 * 1000);
}

/**
 * Tema kelimesini ILIKE aramasına güvenli hale getirir: joker (% _ \) ve kontrol karakterleri atılır,
 * boşluklar sadeleşir, uzunluk kısıtlanır. Boş kalırsa null.
 */
export function sanitizeKeyword(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw
    .replace(/[%_\\]/g, " ")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_KEYWORD_LENGTH);
  return cleaned.length >= 2 ? cleaned : null;
}

// ─── Otomatik günlük artış ────────────────────────────────────────────────────

export interface AutoIncreaseSettings {
  enabled: boolean;
  everyDays: number;
  mode: IncreaseMode;
  value: number;
  max: number;
}

export interface NextTarget {
  target: number;
  /** Hedef bu çağrıda artırıldı mı? */
  increased: boolean;
  /**
   * autoIncreaseLastAt için yeni değer. undefined = dokunma; Date = bunu yaz
   * (ilk çalıştırmada başlangıç noktası ya da artış anı).
   */
  lastAt: Date | undefined;
}

const MS_PER_DAY = 24 * 3600 * 1000;

/**
 * Günlük hedefi bir adım artırır (saf). Kurallar:
 *  - kapalıysa dokunmaz;
 *  - ilk kez çalışıyorsa (lastAt yok) yalnız başlangıç noktasını yazar — artış everyDays sonra gelir;
 *  - everyDays dolmadıysa dokunmaz;
 *  - add: +value (en az +1), multiply: ×value (en az +1);
 *  - mutlak tavan min(max, 500); mevcut hedef zaten tavandaysa değişmez (düşürülmez).
 */
export function nextDailyTarget(
  current: number,
  s: AutoIncreaseSettings,
  lastAt: Date | null,
  now: Date = new Date()
): NextTarget {
  const cap = Math.min(Math.max(1, Math.floor(s.max)), AUTO_INCREASE_HARD_CAP);
  if (!s.enabled) return { target: current, increased: false, lastAt: undefined };
  if (lastAt === null) return { target: current, increased: false, lastAt: now };

  const elapsedDays = (now.getTime() - lastAt.getTime()) / MS_PER_DAY;
  if (elapsedDays < Math.max(1, s.everyDays)) return { target: current, increased: false, lastAt: undefined };
  if (current >= cap) return { target: current, increased: false, lastAt: now };

  const raw = s.mode === "multiply" ? Math.ceil(current * s.value) : current + Math.ceil(s.value);
  const target = Math.min(cap, Math.max(current + 1, raw));
  return { target, increased: true, lastAt: now };
}

// ─── Profil doğrulama (API) ───────────────────────────────────────────────────

const keywordField = z
  .string()
  .max(200)
  .nullable()
  .refine((v) => v === null || sanitizeKeyword(v) !== null, "Tema kelimesi en az 2 harf olmalı")
  .transform((v) => sanitizeKeyword(v));

/** PATCH /api/ebay/accounts/[id]/upload-plan gövdesi — hepsi isteğe bağlı (kısmi güncelleme). */
export const uploadProfileSchema = z
  .object({
    dailyUploadLimit: z.number().int().min(1).max(500).nullable(),
    uploadCategories: z
      .array(z.string().trim().min(1).max(120))
      .max(MAX_UPLOAD_CATEGORIES, `En fazla ${MAX_UPLOAD_CATEGORIES} kategori seçilebilir`),
    ebayPriceMin: z.number().min(0).max(100000).nullable(),
    ebayPriceMax: z.number().min(0).max(100000).nullable(),
    uploadPriceStrategy: z.enum(["cheap", "mixed", "expensive"]),
    uploadApprovalMode: z.enum(["auto", "manual"]),
    /** null = temayı temizle; metin = "önce bunları yükle" (7 gün). */
    priorityKeyword: keywordField,
    autoIncreaseEnabled: z.boolean(),
    autoIncreaseEveryDays: z.number().int().min(1).max(30),
    autoIncreaseMode: z.enum(["add", "multiply"]),
    autoIncreaseValue: z.number().min(0.1).max(100),
    autoIncreaseMax: z.number().int().min(1).max(AUTO_INCREASE_HARD_CAP),
  })
  .partial()
  .strict();

export type UploadProfilePatch = z.infer<typeof uploadProfileSchema>;

/** Birleşik alt/üst fiyat tutarlı mı? (min ≤ max) */
export function isPriceRangeValid(min: number | null, max: number | null): boolean {
  return min === null || max === null || min <= max;
}

/** Kategori listesini tekilleştirir, boşları atar, en fazla 5 tutar. */
export function normalizeCategories(list: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const c of list) {
    const t = c.trim();
    if (t && !seen.has(t)) {
      seen.add(t);
      out.push(t);
    }
  }
  return out.slice(0, MAX_UPLOAD_CATEGORIES);
}
