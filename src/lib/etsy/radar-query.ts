import { Prisma } from "@prisma/client";
import { z } from "zod";
import { ETSY_CATALOG, ETSY_CUSTOM_CATEGORY } from "@/lib/etsy-catalog";
import { CHINA_CATALOG, CHINA_CATEGORY_NAMES } from "@/lib/etsy/china-catalog";
import { prisma } from "@/lib/prisma";
import type { RadarResponse, RadarProductSort, RadarShopSort } from "@/types/etsy-radar";

const categories = ETSY_CATALOG.filter((item) => item.name !== ETSY_CUSTOM_CATEGORY && item.name !== "Digital");
export const radarQuerySchema = z.object({
  section: z.enum(["ours", "china"]).default("ours"),
  category: z.string().optional().default(""), subCategory: z.string().optional().default(""),
  tab: z.enum(["products", "shops"]).default("products"),
  sort: z.enum(["bestseller", "searches", "reviews", "newest", "rising", "daily", "total"]).optional(),
  onlyBestseller: z.enum(["0", "1"]).default("0"), onlyYoungFast: z.enum(["0", "1"]).default("0"),
  only200: z.enum(["0", "1"]).default("0"),
  q: z.string().max(60).default(""), page: z.coerce.number().int().min(1).max(500).default(1),
}).superRefine((value, ctx) => {
  const sectionCategories = value.section === "china"
    ? CHINA_CATALOG.map((item) => ({ name: item.name, subCategories: item.searches.map((s) => s.name) })) : categories;
  const catalog = sectionCategories.find((item) => item.name === value.category);
  if (value.category && !catalog) ctx.addIssue({ code: "custom", path: ["category"], message: "Invalid category" });
  if (value.subCategory && (!catalog || !catalog.subCategories.includes(value.subCategory))) {
    ctx.addIssue({ code: "custom", path: ["subCategory"], message: "Invalid subcategory" });
  }
});
export type RadarQuery = z.infer<typeof radarQuerySchema>;

export function radarScore(input: { bestseller: boolean; popular: boolean; reviewCount: number | null;
  searchCount: number; isAd: boolean }): number {
  return (input.bestseller ? 100 : 0) + (input.popular ? 50 : 0) +
    Math.log1p(input.reviewCount ?? 0) * 10 + Math.log1p(input.searchCount) * 5 - (input.isAd ? 1000 : 0);
}
export function dailySalesFromDays(rows: Array<{ day: string; totalSales: number }>): number | null {
  if (rows.length < 2) return null;
  const ordered = [...rows].sort((a, b) => a.day.localeCompare(b.day));
  const first = ordered[0]; const last = ordered[ordered.length - 1];
  const days = Math.round((Date.parse(`${last.day}T00:00:00Z`) - Date.parse(`${first.day}T00:00:00Z`)) / 86400000);
  return days < 1 || last.totalSales < first.totalSales ? null : (last.totalSales - first.totalSales) / days;
}
export function isYoungFast(input: { openedYear: number | null; dailySales: number | null }, now = new Date()): boolean {
  return input.openedYear !== null && now.getFullYear() - input.openedYear <= 1 &&
    input.dailySales !== null && input.dailySales >= 5;
}
export function yearSalesOf(input: { totalSales: number | null; openedYear: number | null; dailySales: number | null }, now = new Date()): number | null {
  if (input.totalSales === null) return null;
  if (input.openedYear === now.getFullYear()) return input.totalSales;
  if (input.dailySales !== null) return Math.min(input.totalSales, Math.round(input.dailySales * 365));
  if (input.openedYear !== null) return Math.round(input.totalSales / (now.getFullYear() - input.openedYear + 1));
  return null;
}

export async function loadRadar(query: RadarQuery): Promise<RadarResponse> {
  const { category, subCategory, tab, page } = query;
  const sectionCategory = query.section === "china" ? { in: CHINA_CATEGORY_NAMES } : { notIn: CHINA_CATEGORY_NAMES };
  const scope = { category: category || sectionCategory, ...(subCategory ? { subCategory } : {}) };
  const where = { ...scope, ...(query.sort === "rising" ? { firstSeenAt: { gte: new Date(Date.now() - 30 * 86400000) } } : {}),
    ...(query.onlyBestseller === "1" ? { bestseller: true } : {}),
    ...(query.q ? { title: { contains: query.q, mode: "insensitive" as const } } : {}) };
  const shopScope = { categories: { some: { category: category || sectionCategory } } };
  const shopWhere = { ...shopScope, ...(query.onlyYoungFast === "1" ? { youngFast: true } : {}),
    ...(query.only200 === "1" ? { yearSales: { gte: 200 } } : {}),
    ...(query.q ? { shopName: { contains: query.q, mode: "insensitive" as const } } : {}) };
  const productSort: RadarProductSort = (query.sort === "searches" || query.sort === "reviews" ||
    query.sort === "newest" || query.sort === "rising") ? query.sort : "bestseller";
  const shopSort: RadarShopSort = query.sort === "total" || query.sort === "newest" ? query.sort : "daily";
  const pageSize = tab === "products" ? 60 : 30;
  const orderBy: Prisma.EtsyRadarListingOrderByWithRelationInput[] =
    productSort === "searches" ? [{ searchCount: "desc" }, { listingId: "asc" }] :
    productSort === "reviews" ? [{ reviewCount: { sort: "desc", nulls: "last" } }, { listingId: "asc" }] :
    productSort === "newest" ? [{ firstSeenAt: "desc" }, { listingId: "asc" }] :
    productSort === "rising" ? [{ score: "desc" }, { listingId: "asc" }] :
    [{ bestseller: "desc" }, { score: "desc" }, { listingId: "asc" }];
  const [products, productTotal, shopTotal, grouped, maxSeen, bestsellers, youngFastShops] = await Promise.all([
    tab === "products" ? prisma.etsyRadarListing.findMany({ where, orderBy, skip: (page - 1) * pageSize,
      take: pageSize, select: { listingId: true, title: true, price: true, currency: true, imageUrl: true,
        shopName: true, category: true, subCategory: true, rating: true, reviewCount: true,
        bestseller: true, popular: true, isAd: true, searchCount: true } }) : Promise.resolve([]),
    prisma.etsyRadarListing.count({ where }), prisma.etsyRadarShop.count({ where: shopWhere }),
    prisma.etsyRadarListing.groupBy({ by: ["category"], where: { category: sectionCategory }, _count: { _all: true } }),
    prisma.etsyRadarListing.aggregate({ where: scope, _max: { lastSeenAt: true } }),
    prisma.etsyRadarListing.count({ where: { ...scope, bestseller: true } }),
    prisma.etsyRadarShop.count({ where: { ...shopScope, youngFast: true } }),
  ]);
  const shops = tab === "shops" ? await prisma.etsyRadarShop.findMany({ where: shopWhere,
    orderBy: shopSort === "total" ? [{ totalSales: { sort: "desc", nulls: "last" } }, { shopName: "asc" }] :
      shopSort === "newest" ? [{ discoveredAt: "desc" }, { shopName: "asc" }] :
        [{ dailySales: { sort: "desc", nulls: "last" } }, { shopName: "asc" }],
    skip: (page - 1) * pageSize, take: pageSize }) : [];
  const shopNames = shops.map((shop) => shop.shopName);
  const productRows = shopNames.length ? await prisma.$queryRaw<Array<{ shopName: string; listingId: string;
    title: string; imageUrl: string | null }>>(Prisma.sql`SELECT "shopName", "listingId", "title", "imageUrl"
      FROM (SELECT "shopName", "listingId", "title", "imageUrl", ROW_NUMBER() OVER
      (PARTITION BY "shopName" ORDER BY "score" DESC, "listingId" ASC) AS rn
      FROM "EtsyRadarListing" WHERE "shopName" IN (${Prisma.join(shopNames)}) AND "imageUrl" IS NOT NULL
      AND "category" ${query.section === "china" ? Prisma.sql`IN` : Prisma.sql`NOT IN`} (${Prisma.join(CHINA_CATEGORY_NAMES)}))
      ranked WHERE rn <= 8`) : [];
  const shopProducts = new Map<string, typeof productRows>();
  for (const row of productRows) shopProducts.set(row.shopName, [...(shopProducts.get(row.shopName) ?? []), row]);
  const responseShops = shops.map((shop) => ({ ...shop, discoveredAt: shop.discoveredAt.toISOString(),
    dailySales: shop.dailySales === null ? null : Math.round(shop.dailySales * 10) / 10,
    products: (shopProducts.get(shop.shopName) ?? []).map(({ listingId, title, imageUrl }) =>
      ({ listingId, title, imageUrl: imageUrl ?? "" })) }));
  return { summary: { categories: grouped.map((row) => ({ name: row.category, productCount: row._count._all })),
    products: await prisma.etsyRadarListing.count({ where: scope }), bestsellers, shops: await prisma.etsyRadarShop.count({ where: shopScope }),
    youngFastShops, updatedAt: maxSeen._max.lastSeenAt?.toISOString() ?? null }, tab,
    products: products as RadarResponse["products"], shops: responseShops as RadarResponse["shops"],
    total: tab === "products" ? productTotal : shopTotal, page, pageSize };
}
