import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { computeSaleProfit, convertSourceToEbayCurrency } from "@/lib/repricer";
import { AD_FEE_SELECT, resolveExtraCosts, withAdFee } from "@/lib/cross-market";
import { isMarketplaceDisabled, resolveEbayMarketplace } from "@/lib/ebay-markets";
import { effectiveDailyCap, DROPPED_BEFORE_PUBLISH_WHERE } from "@/lib/ebay/upload-plan";

export interface HomeOrder { id: string; title: string; image: string | null; soldPrice: number | null; netProfit: number | null; currency: string }
export interface HomeProduct { id: string; title: string; image: string; price: number | null; profit: number | null; currency: string; sold30: number; views30: number | null }
export interface DashboardHome { pendingOrders: HomeOrder[]; uploads: { done: number; limit: number | null }; bestSeller: { title: string; image: string | null; sold30: number } | null; showcase: HomeProduct[] }
export const NOT_WAITING = ["fulfilled", "cancelled", "refunded"];

const productSelect = { title: true, ebayImageUrls: true, imageUrl: true } satisfies Prisma.ProductSelect;
const orderSelect = { id: true, soldPrice: true, netProfit: true, listing: { select: { ebaySite: true, product: { select: productSelect } } } } satisfies Prisma.OrderSelect;
const showcaseSelect = { id: true, currentPrice: true, ebaySite: true, views30d: true, ebayAccount: { select: AD_FEE_SELECT }, product: { select: { ...productSelect, amazonPrice: true, amazonMarket: true, ebayFeeRate: true, calculatedEbayPrice: true } } } satisfies Prisma.ListingSelect;

type OrderRow = Prisma.OrderGetPayload<{ select: typeof orderSelect }>;
type ShowcaseRow = Prisma.ListingGetPayload<{ select: typeof showcaseSelect }>;

const imageOf = (p: { ebayImageUrls: string[]; imageUrl: string | null }) => p.ebayImageUrls[0] ?? p.imageUrl ?? null;

export function mapPendingOrder(o: OrderRow): HomeOrder {
  const p = o.listing.product;
  return { id: o.id, title: p.title ?? "Ürün", image: imageOf(p), soldPrice: o.soldPrice, netProfit: o.netProfit, currency: resolveEbayMarketplace(o.listing.ebaySite).currency };
}

/** cost: eBay para birimine çevrilmiş kaynak maliyet (bilinmiyorsa null). */
export function mapHomeProduct(l: ShowcaseRow, sold30: number, cost: number | null, extraRate: number): HomeProduct | null {
  const p = l.product;
  const image = imageOf(p);
  if (!image) return null;
  const price = l.currentPrice ?? p.calculatedEbayPrice;
  const profit = price == null || cost == null ? null : computeSaleProfit(price, cost, p.ebayFeeRate, l.ebaySite, extraRate).netProfit;
  return { id: l.id, title: p.title ?? "Ürün", image, price, profit, currency: resolveEbayMarketplace(l.ebaySite).currency, sold30, views30: l.views30d };
}

export async function loadDashboardHome(userId: string, now = new Date()): Promise<DashboardHome> {
  const start = new Date(now); start.setDate(start.getDate() - 30);
  start.setHours(0, 0, 0, 0);
  // Yükleyicinin gün tanımı (worker/jobs/ebay-auto-upload.ts startOfToday): UTC gece yarısı
  const day = new Date(now); day.setUTCHours(0, 0, 0, 0);
  const [orders, sales, accounts, user, listings] = await Promise.all([
    prisma.order.findMany({ where: { userId, fulfillmentStatus: { notIn: NOT_WAITING } }, orderBy: { createdAt: "asc" }, take: 3, select: orderSelect }),
    prisma.order.groupBy({ by: ["listingId"], where: { userId, createdAt: { gte: start }, fulfillmentStatus: { notIn: ["cancelled", "refunded"] } }, _count: { _all: true } }),
    prisma.ebayAccount.findMany({ where: { userId, isActive: true }, select: { id: true, marketplace: true, needsReauth: true, dailyUploadLimit: true, recommendedDailyUpload: true, shieldMode: true } }),
    prisma.user.findUnique({ where: { id: userId }, select: { uploadDailyLimit: true, ebayIntlFeePct: true, ebayFxFeePct: true, crossExtraPct: true, crossExtraFixed: true } }),
    prisma.listing.findMany({ where: { userId, status: "active" }, orderBy: [{ sales30d: { sort: "desc", nulls: "last" } }, { views30d: { sort: "desc", nulls: "last" } }], take: 6, select: showcaseSelect }),
  ]);

  const open = accounts.filter((a) => !a.needsReauth && !isMarketplaceDisabled(a.marketplace));
  const done = open.length ? await prisma.listing.count({ where: { userId, ebayAccountId: { in: open.map((a) => a.id) }, createdAt: { gte: day }, NOT: DROPPED_BEFORE_PUBLISH_WHERE } }) : 0;
  // Yükleyicideki gibi: kendi tavanı olanlar toplanır, ortak havuz (kullanıcı limiti) bir kez eklenir
  const caps = open.map((a) => effectiveDailyCap(a, user?.uploadDailyLimit ?? 0));
  const pooled = caps.some((c) => c.source === "user" && !c.shielded);
  const limit = open.length
    ? caps.reduce((n, c) => n + (c.source === "user" && !c.shielded ? 0 : c.cap), pooled ? user?.uploadDailyLimit ?? 0 : 0)
    : null;

  const counts = new Map(sales.map((s) => [s.listingId, s._count._all]));
  const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  let bestSeller: DashboardHome["bestSeller"] = null;
  if (best) {
    const l = await prisma.listing.findFirst({ where: { userId, id: best[0] }, select: { product: { select: productSelect } } });
    if (l) bestSeller = { title: l.product.title ?? "Ürün", image: imageOf(l.product), sold30: best[1] };
  }

  const showcase = await Promise.all(listings.map(async (l) => {
    const p = l.product;
    const extras = withAdFee(resolveExtraCosts(user, p.amazonMarket, l.ebaySite), l.ebayAccount);
    const cost = p.amazonPrice == null ? null : await convertSourceToEbayCurrency(p.amazonPrice + extras.extraSourceFixed, p.amazonMarket ?? "US", l.ebaySite);
    return mapHomeProduct(l, counts.get(l.id) ?? 0, cost, extras.extraRate);
  }));

  return { pendingOrders: orders.map(mapPendingOrder), uploads: { done, limit }, bestSeller, showcase: showcase.filter((x): x is HomeProduct => x !== null) };
}
