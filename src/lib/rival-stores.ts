// Müşterinin takip ettirdiği rakip eBay mağazaları: girdi temizleme + bulunan ürün sorgusu.
// Sunucu verilen adrese istek ATMAZ; yalnız kullanıcı adını ya da ilan numarasını ayıklar.
import { prisma } from "@/lib/prisma";
import { hasStoreAccess } from "@/lib/store-access";

export const RIVAL_STORE_LIMIT = 10;
export const RIVAL_MARKETPLACE = "EBAY_US";

const SELLER_RE = /^[a-z0-9._*-]{1,64}$/;
const EBAY_HOSTS = new Set(["ebay.com", "www.ebay.com", "m.ebay.com"]);
const INVALID = "Geçerli bir eBay.com satıcı adı ya da ilan linki yaz.";
export const STORE_URL_ERROR = "Mağaza linki yerine o mağazadan bir ilanın linkini yapıştır.";

/** Yalnız kullanıcı adı (adres kabul etmez): küçük harfli ad ya da null. */
export function cleanSellerId(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim().toLowerCase();
  return SELLER_RE.test(s) ? s : null;
}

const ITEM_ID_RE = /^\d{9,15}$/;

/** İlan no ya da ebay.com/itm/[başlık/]<no> linki → ilan no; değilse null. */
export function parseItemId(input: string): string | null {
  const raw = input.trim().toLowerCase();
  if (ITEM_ID_RE.test(raw)) return raw;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  const parts = url.pathname.split("/").filter(Boolean);
  if (!EBAY_HOSTS.has(url.hostname) || parts[0] !== "itm" || parts.length > 3) return null;
  const last = parts[parts.length - 1];
  return ITEM_ID_RE.test(last) ? last : null;
}

/** Kullanıcı adı ya da ebay.com profil/satıcı adresi → kullanıcı adı. */
export function normalizeSeller(input: string): { seller: string } | { error: string } {
  const raw = input.trim().toLowerCase();
  let name = raw;
  if (/[/?]/.test(raw) || raw.startsWith("www.") || EBAY_HOSTS.has(raw)) {
    let url: URL;
    try {
      url = new URL(/^https?:\/\//.test(raw) ? raw : `https://${raw}`);
    } catch {
      return { error: INVALID };
    }
    if (!EBAY_HOSTS.has(url.hostname)) return { error: INVALID };
    const [first, second, third] = url.pathname.split("/").filter(Boolean);
    if (first === "str") return { error: STORE_URL_ERROR };
    name =
      url.searchParams.get("_ssn") ??
      (first === "usr" ? second : first === "sch" && third === "m.html" ? second : undefined) ??
      "";
  }
  const seller = cleanSellerId(name);
  return seller ? { seller } : { error: INVALID };
}

export const RIVAL_ACCESS_ERROR = "Ürünleri görmek için deneme ya da paketi süren aktif bir mağaza gerekli.";

/** Depo verisi yalnız erişimi süren en az bir aktif mağazası olana açılır. */
export async function canViewRivalProducts(userId: string): Promise<boolean> {
  const stores = await prisma.ebayAccount.findMany({ where: { userId, isActive: true }, select: { trialEndsAt: true, paidUntil: true } });
  return stores.some((s) => hasStoreAccess(s));
}

export async function userRivalSellers(userId: string): Promise<string[]> {
  const rows = await prisma.userRivalStore.findMany({ where: { userId, marketplace: RIVAL_MARKETPLACE }, select: { sellerId: true } });
  return rows.map((r) => r.sellerId);
}

export interface RivalProduct {
  id: string;
  asin: string;
  title: string | null;
  imageUrl: string | null;
  amazonPrice: number | null;
  competitorPrice: number | null;
  soldCount: number | null;
  lastSoldAt: Date | null;
  projectedProfit: number | null;
  /** Bu kullanıcının listesindeki, ürünü satan mağazalar. */
  sellers: string[];
  uploaded: boolean;
}

/** Kullanıcının rakip mağazalarından bulunan ABD depo ürünleri, sayfalı (en son satılan önce). */
export async function findRivalProducts(userId: string, skip: number, take: number): Promise<{ total: number; items: RivalProduct[] }> {
  const mine = await userRivalSellers(userId);
  if (mine.length === 0) return { total: 0, items: [] };
  const where = { status: "active", amazonMarket: "US", sourceSellers: { hasSome: mine } };
  const [total, rows] = await Promise.all([
    prisma.depotProduct.count({ where }),
    prisma.depotProduct.findMany({
      where,
      orderBy: [{ lastSoldAt: { sort: "desc", nulls: "last" } }, { id: "asc" }],
      skip,
      take,
      select: {
        id: true, asin: true, title: true, imageUrl: true, amazonPrice: true, competitorPrice: true,
        soldCount: true, lastSoldAt: true, projectedProfit: true, sourceSellers: true,
      },
    }),
  ]);
  const listed = rows.length
    ? await prisma.listing.findMany({
        where: { userId, status: { not: "ended" }, product: { asin: { in: rows.map((r) => r.asin) } } },
        select: { product: { select: { asin: true } } },
      })
    : [];
  const uploaded = new Set(listed.map((l) => l.product.asin));
  const own = new Set(mine);
  return {
    total,
    items: rows.map(({ sourceSellers, ...r }) => ({ ...r, sellers: sourceSellers.filter((s) => own.has(s)), uploaded: uploaded.has(r.asin) })),
  };
}
