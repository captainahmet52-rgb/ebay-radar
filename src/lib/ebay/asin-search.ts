// Başlıkla Amazon ASIN araması — SAF (ağ/DB yok) yardımcılar.
//
// SKU'sunda ASIN olmayan eBay ilanları için:
//   1) buildSearchQuery  → eBay başlığından kısa bir Amazon arama sorgusu üret
//   2) (VDS eklentisi sorguyu Amazon'da arar, sonucu ScanRequest.result'a yazar)
//   3) parseSearchItems  → saklanan sonucu güvenli şekilde ayrıştır
//   4) rankSearchCandidates → adayları sırala, en iyisini (eşik üstündeyse) döndür
//
// Bu modül yalnız ADAY önerir. Nihai confirmed/review kararını yine decideMatch verir
// (verifyMatch) — yani sıfır-hata güvencesi bozulmaz, sadece ASIN bulma adımı otomatikleşir.

import {
  extractModelTokens,
  extractPackCount,
  normalizeTitle,
  titleSimilarity,
  MIN_SHARED_TOKENS,
  PRICE_SANITY_MULTIPLIER,
  TITLE_CONFIRM_THRESHOLD,
} from "@/lib/ebay/asin-matcher";

// ─── Sabitler ───────────────────────────────────────────────────────────────────

/** Sorgudaki en fazla kelime sayısı. */
export const SEARCH_MAX_TOKENS = 10;
/** ScanRequest cleanValue(keyword) üst sınırı 80 karakter — sorgu bunu AŞMAMALI,
 *  yoksa kuyruğa hiç girmez (sessizce atılır). */
export const SEARCH_MAX_CHARS = 80;
/** Sorgu için en az bu kadar kelime gerekir (tek kelime aşırı genel → yanlış eşleşme). */
export const SEARCH_MIN_TOKENS = 2;
/** Sorguda öncelikle korunacak en fazla model-kodu sayısı. */
const MAX_MODEL_TOKENS_KEPT = 3;

/** Aday kabul eşiği — decideMatch'in teyit eşiğiyle aynı (aday zaten confirm edilebilir olsun). */
export const SEARCH_MATCH_THRESHOLD = TITLE_CONFIRM_THRESHOLD;
/** Amazon/eBay fiyat oranı alt sınırı: Amazon eBay'in %15'inden ucuzsa farklı ürün
 *  (aksesuar vs cihaz) olma ihtimali yüksek. Üst sınır decideMatch ile aynı (×5). */
export const PRICE_FLOOR_RATIO = 0.15;
/** Fiyatı bilinmeyen (stokta olmayabilir) adaya küçük ceza. */
const UNKNOWN_PRICE_PENALTY = 0.05;
/** Model kodu ortak çıkarsa güçlü kanıt bonusu. */
const MODEL_MATCH_BONUS = 0.1;
/** İki tarafta da aynı paket adedi yazıyorsa küçük bonus. */
const PACK_MATCH_BONUS = 0.03;
/** Sonuçtan okunacak en fazla aday (eklenti ~birkaç sayfa döndürür; ilk sayfalar yeter). */
const MAX_ITEMS_READ = 60;

// ─── 1) Sorgu üretimi ───────────────────────────────────────────────────────────

// Pazarlama / eBay gürültüsü — marka/model/isim OLMAYAN kelimeler (küçük harf).
const FILLER_WORDS = new Set([
  "new", "brand", "brandnew", "nib", "nwt", "nwot", "used", "refurbished", "preowned",
  "free", "shipping", "ship", "ships", "fast", "quick", "express", "same", "day", "delivery",
  "sale", "hot", "clearance", "discount", "deal", "deals", "promo", "offer", "bargain",
  "lot", "lots", "bundle", "wholesale", "bulk",
  "look", "wow", "rare", "must", "see", "read", "description", "gift", "gifts",
  "genuine", "authentic", "original", "oem",
  "usa", "returns", "warranty", "guaranteed", "seller", "stock", "available",
  "the", "and", "for", "with", "from", "w", "of", "in", "to", "a", "an", "or",
  "best", "top", "quality", "premium", "great", "amazing", "perfect", "popular",
  "trending", "viral", "tiktok", "ebay", "amazon",
]);

// "2 pack", "set of 3", "lot of 5", "4 pcs" gibi adet kalıpları sorgudan çıkar —
// adet farkı sıralamada (extractPackCount çelişkisi) zaten ele alınır.
const PACK_PHRASES = [
  /\b(?:lot|set|pack)\s+of\s+\d{1,3}\b/gi,
  /\b\d{1,3}\s*[-\s]?\s*(?:pack|packs|pcs|pc|pieces|piece|count|ct|pairs?|sets?)\b/gi,
];

/** Bir kelime model kodu gibi mi? (harf + rakam, >=4 — asin-matcher ile aynı kural) */
function isModelLike(token: string): boolean {
  return extractModelTokens(token).size > 0;
}

/** Emoji/sembolleri at; harf-rakam-tire-kesme işareti-sayı içi noktayı koru. SAF. */
function sanitizeTitle(title: string): string {
  let t = title.normalize("NFKC");
  for (const re of PACK_PHRASES) t = t.replace(re, " ");
  return t
    .replace(/[^\p{L}\p{N}\s'\-.]/gu, " ") // emoji, @, !, *, /, vb.
    .replace(/(?<!\d)\.|\.(?!\d)/g, " ") // sayı dışı noktalar ("3.5mm" korunur)
    .replace(/(?<![\p{L}\p{N}])-+|-+(?![\p{L}\p{N}])/gu, " ") // sahipsiz tireler
    .replace(/(?<![\p{L}\p{N}])'+|'+(?![\p{L}\p{N}])/gu, " ");
}

/**
 * eBay başlığından kısa Amazon arama sorgusu üretir (SAF).
 * - Pazarlama/eBay gürültüsü, emoji, adet kalıpları atılır; tekrarlar elenir.
 * - Marka + model kodları + ana isimler korunur; en fazla SEARCH_MAX_TOKENS kelime /
 *   SEARCH_MAX_CHARS karakter. Model kodları kırpmada ÖNCELİKLİDİR.
 * - Çok kısa/genel başlıkta (SEARCH_MIN_TOKENS altı) null döner → aranmaz.
 * Dönen değer küçük harfli ve ScanRequest cleanValue ile uyumludur.
 */
export function buildSearchQuery(title: string | null | undefined): string | null {
  if (!title) return null;

  const seen = new Set<string>();
  const tokens: string[] = [];
  for (const raw of sanitizeTitle(title).toLowerCase().split(/\s+/)) {
    const tok = raw.replace(/^['-]+|['-]+$/g, "");
    if (tok.length < 2 && !/^\d$/.test(tok)) continue;
    if (FILLER_WORDS.has(tok) || FILLER_WORDS.has(tok.replace(/-/g, ""))) continue;
    if (seen.has(tok)) continue;
    seen.add(tok);
    tokens.push(tok);
  }
  if (tokens.length < SEARCH_MIN_TOKENS) return null;

  // Hangi kelimeler tutulacak: önce model kodları (en çok 3), sonra en baştakiler.
  const keep = new Set<number>();
  tokens.forEach((t, i) => {
    if (keep.size < MAX_MODEL_TOKENS_KEPT && isModelLike(t)) keep.add(i);
  });
  for (let i = 0; i < tokens.length && keep.size < SEARCH_MAX_TOKENS; i++) keep.add(i);

  // Özgün sırayı koruyarak birleştir; karakter sınırını aşarsa SONDAN (model olmayan) at.
  let order = [...keep].sort((a, b) => a - b);
  let query = order.map((i) => tokens[i]).join(" ");
  while (query.length > SEARCH_MAX_CHARS && order.length > SEARCH_MIN_TOKENS) {
    let drop = -1;
    for (let k = order.length - 1; k >= 0; k--) {
      if (!isModelLike(tokens[order[k]])) {
        drop = k;
        break;
      }
    }
    if (drop === -1) drop = order.length - 1;
    order = order.filter((_, k) => k !== drop);
    query = order.map((i) => tokens[i]).join(" ");
  }

  if (query.length > SEARCH_MAX_CHARS) query = query.slice(0, SEARCH_MAX_CHARS).trim();
  const wordCount = query.split(" ").filter(Boolean).length;
  return wordCount >= SEARCH_MIN_TOKENS && query.length >= 2 ? query : null;
}

// ─── 2) Sonuç ayrıştırma ────────────────────────────────────────────────────────

/** Eklentinin keyword sonucundaki tek ürün (yalnız bizim okuduğumuz alanlar). */
export interface SearchItem {
  asin: string;
  title: string;
  price: number | null;
  currency: string | null;
  reviews: number | null;
  position: number | null;
  sponsored: boolean;
}

const ASIN_RE = /^[A-Z0-9]{10}$/;

function numOrNull(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/**
 * ScanRequest.result (Json) → güvenli SearchItem listesi (SAF).
 * Beklenen biçim: { items: [{ asin, title, price, currency, reviews, position, sponsored, ... }] }.
 * Bozuk/eksik veri → boş liste (asla fırlatmaz). Geçersiz ASIN'ler atılır.
 */
export function parseSearchItems(result: unknown): SearchItem[] {
  if (!result || typeof result !== "object") return [];
  const rawItems = (result as { items?: unknown }).items;
  if (!Array.isArray(rawItems)) return [];

  const out: SearchItem[] = [];
  for (const it of rawItems.slice(0, MAX_ITEMS_READ)) {
    if (!it || typeof it !== "object") continue;
    const r = it as Record<string, unknown>;
    const asin = typeof r.asin === "string" ? r.asin.trim().toUpperCase() : "";
    if (!ASIN_RE.test(asin)) continue;
    const price = numOrNull(r.price);
    out.push({
      asin,
      title: typeof r.title === "string" ? r.title : "",
      price: price !== null && price > 0 ? price : null,
      currency: typeof r.currency === "string" && r.currency ? r.currency.toUpperCase() : null,
      reviews: numOrNull(r.reviews),
      position: numOrNull(r.position),
      sponsored: r.sponsored === true,
    });
  }
  return out;
}

// ─── 3) Aday sıralama ───────────────────────────────────────────────────────────

export interface SearchListingInput {
  title: string | null;
  price: number | null;
  currency?: string | null;
}

export interface RankedCandidate {
  asin: string;
  title: string;
  price: number | null;
  /** Sıralama puanı (benzerlik + kanıt bonusları − cezalar); yalnız adaylar arası kıyas içindir */
  score: number;
  /** Ham başlık benzerliği (eşik buna uygulanır), 0..1 */
  similarity: number;
}

/** Ortak anlamlı kelime sayısı (decideMatch'teki "shared" ile aynı tanım). */
function sharedTokenCount(a: string, b: string): number {
  const A = new Set(normalizeTitle(a));
  const B = new Set(normalizeTitle(b));
  let n = 0;
  for (const w of A) if (B.has(w)) n++;
  return n;
}

/** Fiyat oranı makul mü? Para birimi farklıysa/bilinmiyorsa karşılaştırma yapılmaz (true). */
export function isPriceSane(
  ebayPrice: number | null,
  ebayCurrency: string | null | undefined,
  amazonPrice: number | null,
  amazonCurrency: string | null
): boolean {
  if (ebayPrice === null || ebayPrice <= 0 || amazonPrice === null || amazonPrice <= 0) return true;
  if (ebayCurrency && amazonCurrency && ebayCurrency.toUpperCase() !== amazonCurrency.toUpperCase()) {
    return true; // farklı para birimi → ham oran anlamsız
  }
  const ratio = amazonPrice / ebayPrice;
  return ratio <= PRICE_SANITY_MULTIPLIER && ratio >= PRICE_FLOOR_RATIO;
}

/** Tek bir adayı puanlar; elenmesi gerekiyorsa null (SAF). */
function scoreCandidate(listing: SearchListingInput, item: SearchItem): RankedCandidate | null {
  if (item.sponsored) return null; // sponsorlu sonuç = organik eşleşme kanıtı değil
  const ebayTitle = listing.title ?? "";
  if (!item.title || !ebayTitle) return null;

  const similarity = titleSimilarity(ebayTitle, item.title);
  if (similarity < SEARCH_MATCH_THRESHOLD) return null;
  if (sharedTokenCount(ebayTitle, item.title) < MIN_SHARED_TOKENS) return null;

  // Model kodu çelişkisi (iki tarafta da var, hiç ortak yok) → farklı ürün
  const ebayModels = extractModelTokens(ebayTitle);
  const amazonModels = extractModelTokens(item.title);
  const modelOverlap = [...ebayModels].some((m) => amazonModels.has(m));
  if (ebayModels.size > 0 && amazonModels.size > 0 && !modelOverlap) return null;

  // Paket adedi çelişkisi → farklı ürün (1'li vs 4'lü)
  const ebayPack = extractPackCount(ebayTitle);
  const amazonPack = extractPackCount(item.title);
  if (ebayPack !== null && amazonPack !== null && ebayPack !== amazonPack) return null;

  if (!isPriceSane(listing.price, listing.currency, item.price, item.currency)) return null;

  let score = similarity;
  if (modelOverlap) score += MODEL_MATCH_BONUS;
  if (ebayPack !== null && ebayPack === amazonPack) score += PACK_MATCH_BONUS;
  if (item.price === null) score -= UNKNOWN_PRICE_PENALTY;
  score = Math.max(0, score); // üst sınır YOK: bonuslar eşit-benzerlikte ayrım yapabilsin

  return { asin: item.asin, title: item.title, price: item.price, score, similarity };
}

/**
 * Arama sonuçlarından bir ilan için EN İYİ adayı seçer (SAF). Eşik altı/uygun aday
 * yoksa null. Aynı ASIN birden çok kez geçerse en iyi puanı kalır. Eşitlikte organik
 * sırası önde olan, sonra yorumu çok olan kazanır (deterministik).
 */
export function rankSearchCandidates(
  listing: SearchListingInput,
  items: readonly SearchItem[]
): RankedCandidate | null {
  let best: { cand: RankedCandidate; position: number; reviews: number } | null = null;
  for (const item of items) {
    const cand = scoreCandidate(listing, item);
    if (!cand) continue;
    const position = item.position ?? Number.MAX_SAFE_INTEGER;
    const reviews = item.reviews ?? 0;
    const better =
      !best ||
      cand.score > best.cand.score + 1e-9 ||
      (Math.abs(cand.score - best.cand.score) <= 1e-9 &&
        (position < best.position || (position === best.position && reviews > best.reviews)));
    if (better) best = { cand, position, reviews };
  }
  return best ? best.cand : null;
}

// ─── 4) Durum kararları (SAF) ───────────────────────────────────────────────────

export const REASON_NO_MATCH = "Amazon aramasında eşleşen ürün bulunamadı";
export const REASON_SEARCH_FAILED = "Arama yapılamadı";
export const REASON_TITLE_TOO_SHORT = "Başlık Amazon araması için çok kısa/genel";
export const REASON_SEARCHING = "Amazon'da başlıkla aranıyor — eklenti sonucu bekleniyor";
export const REASON_SEARCH_FOUND = "Amazon aramasında aday bulundu — doğrulama bekliyor";

/** Aynı ilan bu süreden önce yeniden aranmaz. */
export const RESEARCH_COOLDOWN_MS = 7 * 24 * 3600_000;
/** Bu süreyi aşan "searching" bekleyişte arayüz "eklenti kapalı olabilir" uyarısı verir. */
export const SEARCH_STALE_WARN_MS = 3600_000;

export interface SearchOutcome {
  matchStatus: "pending" | "unmatched";
  detectedAsin: string | null;
  matchConfidence: number;
  matchReason: string;
}

/**
 * Biten (done/failed) bir aramanın sonucundan ilanın yeni durumunu hesaplar (SAF).
 *  failed                 → unmatched, "Arama yapılamadı"
 *  done + uygun aday      → pending (+ detectedAsin) — doğrulamaya devredilir
 *  done + aday yok/boş    → unmatched, "Amazon aramasında eşleşen ürün bulunamadı"
 */
export function decideSearchOutcome(
  listing: SearchListingInput,
  request: { status: "done" | "failed"; result: unknown }
): SearchOutcome {
  if (request.status === "failed") {
    return { matchStatus: "unmatched", detectedAsin: null, matchConfidence: 0, matchReason: REASON_SEARCH_FAILED };
  }
  const best = rankSearchCandidates(listing, parseSearchItems(request.result));
  if (!best) {
    return { matchStatus: "unmatched", detectedAsin: null, matchConfidence: 0, matchReason: REASON_NO_MATCH };
  }
  return {
    matchStatus: "pending",
    detectedAsin: best.asin,
    matchConfidence: best.similarity,
    matchReason: REASON_SEARCH_FOUND,
  };
}

/**
 * Bu ilan yeniden aranabilir mi? (SAF) Hiç aranmamışsa evet; arandıysa 7 gün dolmadan hayır.
 */
export function canResearch(searchedAt: Date | null, now: Date = new Date()): boolean {
  if (!searchedAt) return true;
  return now.getTime() - searchedAt.getTime() >= RESEARCH_COOLDOWN_MS;
}
