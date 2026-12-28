// eBay Taxonomy API — kategori ağacı + aspect (item specifics) yönetimi
// Application token kullanır (user token değil).
// Sonuçlar Redis'te TTL ile cache'lenir; token asla log'a yazılmaz.

import Redis from "ioredis";
import { getApplicationToken } from "@/lib/ebay/oauth";

// ─── Redis bağlantısı ──────────────────────────────────────────────────────────
// queues.ts ile aynı URL parsing mantığı; BullMQ'nun iç Redis'inden ayrı bir
// istemci — taxonomy cache'i için single connection yeterli.

function buildRedisClient(): Redis {
  const url = process.env.REDIS_URL ?? "redis://localhost:6379";
  try {
    const parsed = new URL(url);
    return new Redis({
      host: parsed.hostname || "localhost",
      port: parseInt(parsed.port || "6379", 10),
      password: parsed.password || undefined,
      maxRetriesPerRequest: 3,
      enableReadyCheck: false,
      lazyConnect: true,
    });
  } catch {
    return new Redis({
      host: "localhost",
      port: 6379,
      maxRetriesPerRequest: 3,
      enableReadyCheck: false,
      lazyConnect: true,
    });
  }
}

// Modül-level singleton — her import yeni bağlantı açmaz.
let redisClient: Redis | null = null;

function getRedis(): Redis {
  if (!redisClient) {
    redisClient = buildRedisClient();
  }
  return redisClient;
}

// ─── eBay API base URL ─────────────────────────────────────────────────────────

function getApiBaseUrl(): string {
  return process.env.EBAY_SANDBOX === "true"
    ? "https://api.sandbox.ebay.com"
    : "https://api.ebay.com";
}

// ─── Tipler ───────────────────────────────────────────────────────────────────

export interface CategoryTreeNode {
  categoryId: string;
  categoryName: string;
  childCategoryTreeNodes?: CategoryTreeNode[];
}

export interface CategoryAspect {
  localizedAspectName: string;
  aspectConstraint: {
    aspectRequired: boolean;
    itemToAspectCardinality: string;
    // FREE_TEXT | SELECTION_ONLY (SELECTION_ONLY → yalnız listedeki değerler)
    aspectMode?: string;
    // REQUIRED | RECOMMENDED | OPTIONAL
    aspectUsage?: string;
    aspectDataType?: string;
    aspectFormat?: string;
  };
  aspectValues?: Array<{ localizedValue: string }>;
}

// eBay API'nin get_default_category_tree_id endpoint yanıtı
interface DefaultCategoryTreeIdResponse {
  categoryTreeId: string;
  categoryTreeVersion: string;
}

// eBay API'nin category_tree endpoint yanıtı
interface CategoryTreeResponse {
  rootCategoryNode: {
    category: { categoryId: string; categoryName: string };
    childCategoryTreeNodes?: RawCategoryNode[];
  };
}

interface RawCategoryNode {
  category: { categoryId: string; categoryName: string };
  childCategoryTreeNodes?: RawCategoryNode[];
}

// eBay API'nin get_item_aspects_for_category endpoint yanıtı
interface AspectsForCategoryResponse {
  aspects: Array<{
    localizedAspectName: string;
    aspectConstraint: {
      aspectRequired: boolean;
      itemToAspectCardinality: string;
      aspectMode?: string;
      aspectUsage?: string;
      aspectDataType?: string;
      aspectFormat?: string;
    };
    aspectValues?: Array<{ localizedValue: string }>;
  }>;
}

// ─── Yardımcı fonksiyonlar ────────────────────────────────────────────────────

/** Uygulama token ile eBay GET isteği atar. Token log'a yazılmaz. */
async function ebayGet<T>(path: string, params?: Record<string, string>): Promise<T> {
  const token = await getApplicationToken();

  let url = `${getApiBaseUrl()}${path}`;
  if (params && Object.keys(params).length > 0) {
    url = `${url}?${new URLSearchParams(params).toString()}`;
  }

  const response = await fetch(url, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(30_000),
  });

  if (!response.ok) {
    let errorBody = "";
    try {
      errorBody = JSON.stringify(await response.json());
    } catch {
      errorBody = await response.text().catch(() => "");
    }
    throw new Error(
      `eBay Taxonomy API hatası [GET ${path}]: ${response.status} ${response.statusText} — ${errorBody}`
    );
  }

  return response.json() as Promise<T>;
}

/** Kategori ağacının default tree ID'sini al */
async function getCategoryTreeId(marketplaceId: string): Promise<string> {
  const data = await ebayGet<DefaultCategoryTreeIdResponse>(
    "/commerce/taxonomy/v1/get_default_category_tree_id",
    { marketplace_id: marketplaceId }
  );
  return data.categoryTreeId;
}

/** eBay raw node'unu CategoryTreeNode'a dönüştür (recursive) */
function normalizeNode(raw: RawCategoryNode): CategoryTreeNode {
  const node: CategoryTreeNode = {
    categoryId: raw.category.categoryId,
    categoryName: raw.category.categoryName,
  };
  if (raw.childCategoryTreeNodes && raw.childCategoryTreeNodes.length > 0) {
    node.childCategoryTreeNodes = raw.childCategoryTreeNodes.map(normalizeNode);
  }
  return node;
}

// ─── Dışa açık fonksiyonlar ───────────────────────────────────────────────────

/**
 * Verilen marketplace'in tam kategori ağacını döndürür.
 * Redis cache key: "ebay:taxonomy:tree:{marketplaceId}" — TTL 24 saat.
 */
export async function getCategoryTree(
  marketplaceId = "EBAY_US"
): Promise<CategoryTreeNode[]> {
  const cacheKey = `ebay:taxonomy:tree:${marketplaceId}`;
  const redis = getRedis();

  const cached = await redis.get(cacheKey);
  if (cached !== null) {
    return JSON.parse(cached) as CategoryTreeNode[];
  }

  const treeId = await getCategoryTreeId(marketplaceId);

  const treeData = await ebayGet<CategoryTreeResponse>(
    `/commerce/taxonomy/v1/category_tree/${treeId}`
  );

  const root = treeData.rootCategoryNode;
  const nodes: CategoryTreeNode[] = root.childCategoryTreeNodes
    ? root.childCategoryTreeNodes.map(normalizeNode)
    : [];

  await redis.set(cacheKey, JSON.stringify(nodes), "EX", 24 * 60 * 60);

  return nodes;
}

/**
 * Belirli bir kategori için tüm aspect'leri döndürür.
 * Redis cache key: "ebay:taxonomy:aspects:{categoryId}" — TTL 6 saat.
 */
export async function getAspectsForCategory(
  categoryId: string,
  marketplaceId = "EBAY_US"
): Promise<CategoryAspect[]> {
  // Kategori numaraları pazara özgü (US 9355 ≠ UK 9355) → cache anahtarında pazar var
  const cacheKey = `ebay:taxonomy:aspects:v3:${marketplaceId}:${categoryId}`;
  const redis = getRedis();

  const cached = await redis.get(cacheKey);
  if (cached !== null) {
    return JSON.parse(cached) as CategoryAspect[];
  }

  const read = async (market: string) =>
    ebayGet<AspectsForCategoryResponse>(
      `/commerce/taxonomy/v1/category_tree/${await getCategoryTreeId(market)}/get_item_aspects_for_category`,
      { category_id: categoryId }
    );
  // Oto/tekne parçası kategorileri ABD ağacında yoktur, ayrı Motors ağacındadır.
  const data = await read(marketplaceId).catch((err: unknown) => {
    if (marketplaceId !== "EBAY_US") throw err;
    return read(MOTORS_TREE_MARKET).catch(() => {
      throw err;
    });
  });

  const aspects: CategoryAspect[] = (data.aspects ?? []).map((a) => ({
    localizedAspectName: a.localizedAspectName,
    aspectConstraint: {
      aspectRequired: a.aspectConstraint.aspectRequired,
      itemToAspectCardinality: a.aspectConstraint.itemToAspectCardinality,
      aspectMode: a.aspectConstraint.aspectMode,
      aspectUsage: a.aspectConstraint.aspectUsage,
      aspectDataType: a.aspectConstraint.aspectDataType,
      aspectFormat: a.aspectConstraint.aspectFormat,
    },
    aspectValues: a.aspectValues?.map((v) => ({ localizedValue: v.localizedValue })),
  }));

  await redis.set(cacheKey, JSON.stringify(aspects), "EX", 6 * 60 * 60);

  return aspects;
}

/**
 * Bir kategori için zorunlu aspect adlarını döndürür.
 * aspectConstraint.aspectRequired === true olanlar filtrelenir.
 */
export async function getRequiredAspects(
  categoryId: string,
  marketplaceId = "EBAY_US"
): Promise<string[]> {
  const aspects = await getAspectsForCategory(categoryId, marketplaceId);
  return aspects
    .filter((a) => a.aspectConstraint.aspectRequired === true)
    .map((a) => a.localizedAspectName);
}

/**
 * Kategori için "Condition" aspect'inin var olup olmadığını ve
 * zorunlu olup olmadığını kontrol eder.
 */
export async function isConditionRequired(categoryId: string): Promise<boolean> {
  const aspects = await getAspectsForCategory(categoryId);
  const condition = aspects.find(
    (a) => a.localizedAspectName.toLowerCase() === "condition"
  );
  return condition?.aspectConstraint.aspectRequired === true;
}

/**
 * Giyim/ayakkabı kategorilerinde beden değerini eBay standardına normalize eder.
 * "Size" aspect'inin kabul ettiği değerler listesine göre en yakın eşleşme bulunur.
 * Eşleşme yoksa "One Size" döner.
 */
export async function normalizeSizeAspect(
  size: string,
  categoryId: string
): Promise<string> {
  const aspects = await getAspectsForCategory(categoryId);

  const sizeAspect = aspects.find(
    (a) => a.localizedAspectName.toLowerCase() === "size"
  );

  if (!sizeAspect || !sizeAspect.aspectValues || sizeAspect.aspectValues.length === 0) {
    return "One Size";
  }

  const acceptedValues = sizeAspect.aspectValues.map((v) => v.localizedValue);

  // Tam eşleşme
  const exactMatch = acceptedValues.find((v) => v === size);
  if (exactMatch !== undefined) {
    return exactMatch;
  }

  // Lowercase + trim ile eşleşme
  const normalizedInput = size.toLowerCase().trim();
  const fuzzyMatch = acceptedValues.find(
    (v) => v.toLowerCase().trim() === normalizedInput
  );
  if (fuzzyMatch !== undefined) {
    return fuzzyMatch;
  }

  return "One Size";
}

// ─── Kategori önerisi (pazar başına) ──────────────────────────────────────────

/** Taxonomy API'nin Motors ağacı için beklediği pazar adı (Inventory API'de adı farklı: EBAY_MOTORS). */
const MOTORS_TREE_MARKET = "EBAY_MOTORS_US";
/** Koleksiyon kökleri: yeni ürün için yanlış (US/UK/AU/DE: Collectibles, Antiques, Art). */
const COLLECTIBLE_ROOTS = new Set(["1", "20081", "353", "550"]);
const VEHICLE_WORDS =
  /\b(car|truck|vehicle|automotive|transmission|clutch|hitch|trailer|boat|motorcycle|atv|rv|engine|brake|tail ?lights?|headlights?|lug nuts?|center console|door hinge|window switch|silverado|bronco|jeep|f-?150)\b/i;

const SUGGESTION_MAX_WORDS = 8;
const SUGGESTION_TTL_S = 7 * 24 * 60 * 60;

/** Başlıktan eBay kategori önerisi sorgusu üretir (saf): sade kelimeler, ilk 8. */
export function buildSuggestionQuery(title: string): string {
  return title
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1)
    .slice(0, SUGGESTION_MAX_WORDS)
    .join(" ")
    .toLowerCase();
}

interface CategorySuggestionsResponse {
  categorySuggestions?: Array<{
    category?: { categoryId?: string; categoryName?: string };
    categoryTreeNodeAncestors?: Array<{ categoryId?: string; categoryTreeNodeLevel?: number }>;
  }>;
}

interface PickedSuggestion {
  id: string | null;
  /** eBay'in İLK önerisi koleksiyon kökündeydi → ürün büyük ihtimalle bu ağaçta yok. */
  collectibleFirst: boolean;
}

/** Koleksiyon kökünde olmayan ilk öneri; hepsi koleksiyonsa ilk öneri (saf). */
export function pickSuggestion(data: CategorySuggestionsResponse): PickedSuggestion {
  const all = (data.categorySuggestions ?? []).filter((s) => s.category?.categoryId);
  const isCollectible = (s: (typeof all)[number]) =>
    [s.category, ...(s.categoryTreeNodeAncestors ?? [])].some((n) => COLLECTIBLE_ROOTS.has(n?.categoryId ?? ""));
  const best = all.find((s) => !isCollectible(s)) ?? all[0];
  return { id: best?.category?.categoryId ?? null, collectibleFirst: all.length > 0 && isCollectible(all[0]) };
}

/**
 * Ürün başlığına göre O PAZARIN kategori ağacından en uygun (yaprak) kategoriyi
 * önerir — eBay Taxonomy getCategorySuggestions. Bulunamazsa null.
 */
export async function suggestCategoryId(title: string, marketplaceId: string): Promise<string | null> {
  return (await suggest(title, marketplaceId)).id;
}

/** Redis: "ebay:taxonomy:suggest:v2:{marketplace}:{query}" — 7 gün. */
async function suggest(title: string, marketplaceId: string): Promise<PickedSuggestion> {
  const q = buildSuggestionQuery(title);
  if (!q) return { id: null, collectibleFirst: false };
  const cacheKey = `ebay:taxonomy:suggest:v2:${marketplaceId}:${q}`;
  const redis = getRedis();
  const cached = await redis.get(cacheKey);
  if (cached !== null) return JSON.parse(cached) as PickedSuggestion;

  const treeId = await getCategoryTreeId(marketplaceId);
  const data = await ebayGet<CategorySuggestionsResponse>(
    `/commerce/taxonomy/v1/category_tree/${treeId}/get_category_suggestions`,
    { q }
  );
  const picked = pickSuggestion(data);
  await redis.set(cacheKey, JSON.stringify(picked), "EX", SUGGESTION_TTL_S);
  return picked;
}

/**
 * Kategori önerisi için denenecek başlıklar, ÖNCELİK sırasıyla (saf): önce rakip eBay başlığı
 * (alıcıların kelimeleri), sonra Amazon başlığı. Boş / aynı sorguya inenler tekrarlanmaz.
 */
export function suggestionTitleOrder(title: string, competitorTitle?: string | null): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const t of [competitorTitle ?? "", title]) {
    const q = buildSuggestionQuery(t);
    if (!q || seen.has(q)) continue;
    seen.add(q);
    out.push(t);
  }
  return out;
}

/** İlk bulunan öneriyi döndürür (saf mantık; arama fonksiyonu enjekte edilir → test edilebilir). */
export async function firstSuggestion(
  titles: string[],
  lookup: (title: string) => Promise<string | null>
): Promise<string | null> {
  for (const t of titles) {
    const id = await lookup(t);
    if (id) return id;
  }
  return null;
}

/**
 * Rakip başlığı varsa kategoriyi ÖNCE onunla öner (eBay alıcılarının kelimeleri), bulunamazsa
 * Amazon başlığına düş. Her sorgu suggestCategoryId'nin Redis önbelleğinden geçer (7 gün).
 */
export function suggestCategoryIdFor(
  title: string,
  competitorTitle: string | null | undefined,
  marketplaceId: string
): Promise<string | null> {
  return firstSuggestion(suggestionTitleOrder(title, competitorTitle), (t) => suggestCategoryId(t, marketplaceId));
}

/**
 * İlanın kategorisi + teklifin açılacağı pazar. ABD'de oto/tekne parçası Motors'a gider:
 * rakip ilan zaten Motors'taysa ya da ABD ağacı ürünü koleksiyona atıp başlık araç parçası diyorsa.
 */
export async function suggestListingCategory(
  title: string,
  competitor: { title: string | null; categoryPath: string | null } | null,
  marketplaceId: string
): Promise<{ categoryId: string | null; offerMarketplaceId: string }> {
  const titles = suggestionTitleOrder(title, competitor?.title);
  if (marketplaceId === "EBAY_US" && titles.length > 0) {
    const isRivalInMotors = /\bebay motors\b/i.test(competitor?.categoryPath ?? "");
    const isMotors =
      isRivalInMotors ||
      (VEHICLE_WORDS.test(titles.join(" ")) && (await suggest(titles[0], marketplaceId)).collectibleFirst);
    const motorsId = isMotors ? await firstSuggestion(titles, (t) => suggestCategoryId(t, MOTORS_TREE_MARKET)) : null;
    if (motorsId) return { categoryId: motorsId, offerMarketplaceId: "EBAY_MOTORS" };
  }
  return {
    categoryId: await suggestCategoryIdFor(title, competitor?.title, marketplaceId),
    offerMarketplaceId: marketplaceId,
  };
}
