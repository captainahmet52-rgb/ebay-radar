import { z } from "zod";
import { ETSY_CATALOG, ETSY_CUSTOM_CATEGORY } from "@/lib/etsy-catalog";
import { prisma } from "@/lib/prisma";
import { dailySalesFromDays, isYoungFast, radarScore, yearSalesOf } from "@/lib/etsy/radar-query";
import { radarKeyword } from "@/lib/etsy/radar-keywords";
import { CHINA_CATALOG, isChinaCategory } from "@/lib/etsy/china-catalog";
import { matchResultSchema, pendingMatches } from "@/lib/etsy/radar-match";
import { pendingReviews, reviewResultSchema } from "@/lib/etsy/radar-review";
import type { ResearchSource } from "@/types/etsy-radar";

const nullable = <T extends z.ZodType>(schema: T) => schema.nullable();
const nonnegative = z.number().int().min(0).max(2_000_000_000);
const listing = z.object({ listingId: z.string().regex(/^\d{5,15}$/), title: z.string().min(1).max(300),
  price: nullable(z.number().min(0).max(1e7)), currency: nullable(z.string().regex(/^[A-Z]{3}$/)),
  imageUrl: nullable(z.string().startsWith("https://i.etsystatic.com/")), shopName: z.string().regex(/^[A-Za-z0-9]{3,30}$/),
  rating: nullable(z.number().min(0).max(5)), reviewCount: nullable(nonnegative), bestseller: z.boolean(), popular: z.boolean(), isAd: z.boolean() });
const search = z.object({ type: z.literal("search"), category: z.string(), subCategory: z.string(), listings: z.array(listing).max(100) })
  .refine((v) => radarKeyword(v.category, v.subCategory) !== null);
const shop = z.union([
  z.object({ type: z.literal("shop"), shopName: z.string().regex(/^[A-Za-z0-9]{3,30}$/), missing: z.literal(true) }),
  z.object({ type: z.literal("shop"), shopName: z.string().regex(/^[A-Za-z0-9]{3,30}$/), totalSales: nonnegative,
    rating: nullable(z.number().min(0).max(5)), reviewCount: nullable(nonnegative), location: nullable(z.string().max(120)), openedYear: nullable(z.number().int().min(2005).max(new Date().getFullYear())) }),
]);
export const radarCollectSchema = z.union([search, shop, matchResultSchema, reviewResultSchema]);

export async function collectPlan(sources: ResearchSource[], withReviews = false) {
  const own = ETSY_CATALOG.filter((c) => c.name !== ETSY_CUSTOM_CATEGORY && c.name !== "Digital")
    .flatMap(({ name, subCategories }) => subCategories.filter((sub) => radarKeyword(name, sub)).map((sub) => ({ category: name, subCategory: sub, query: radarKeyword(name, sub)! })));
  const china = CHINA_CATALOG.flatMap(({ name, searches }) => searches.map((s) => ({ category: name, subCategory: s.name, query: s.query })));
  // Eklenti kayıtlı indeksten devam eder; Çin aramaları listenin tamamına yayılmalı.
  const pairs = own.flatMap((pair, i) => [pair, china[i % china.length]]);
  const now = Date.now();
  const shops = await prisma.etsyRadarShop.findMany({ where: { OR: [{ checkedAt: null }, { totalSales: { gte: 200 }, checkedAt: { lt: new Date(now - 20 * 3600000) } }, { checkedAt: { lt: new Date(now - 30 * 86400000) } }] },
    orderBy: [{ checkedAt: { sort: "asc", nulls: "first" } }, { discoveredAt: "asc" }], take: 30, select: { shopName: true } });
  return { searches: pairs, shops: shops.map((x) => x.shopName), matches: await pendingMatches(sources), ...(withReviews ? { reviews: await pendingReviews() } : {}) };
}

export async function saveSearch(input: z.infer<typeof search>) {
  const listings = [...new Map(input.listings.map((x) => [x.listingId, x])).values()];
  const ids = listings.map((x) => x.listingId);
  const existing = await prisma.etsyRadarListing.findMany({ where: { listingId: { in: ids } } });
  const byId = new Map(existing.map((x) => [x.listingId, x]));
  const creates = listings.filter((x) => !byId.has(x.listingId)).map((x) => ({ ...x, category: input.category, subCategory: input.subCategory, score: radarScore({ ...x, searchCount: 1 }) }));
  const updates = listings.filter((x) => byId.has(x.listingId)).map((x) => { const old = byId.get(x.listingId)!; const merged = { ...x, price: x.price ?? old.price, imageUrl: x.imageUrl ?? old.imageUrl, rating: x.rating ?? old.rating, reviewCount: x.reviewCount ?? old.reviewCount }; // Bizim katalog Çin'i ezer; yoksa ürün müşteri radarından kaybolur.
    const kept = isChinaCategory(old.category) && !isChinaCategory(input.category) ? input : old; return prisma.etsyRadarListing.update({ where: { listingId: x.listingId }, data: { ...merged, category: kept.category, subCategory: kept.subCategory, searchCount: old.searchCount + 1, score: radarScore({ ...merged, searchCount: old.searchCount + 1 }) } }); });
  const qualified = listings.filter((x) => x.bestseller || x.popular || (x.reviewCount ?? 0) >= 20);
  const names = [...new Set(qualified.map((x) => x.shopName))];
  await prisma.$transaction([prisma.etsyRadarListing.createMany({ data: creates, skipDuplicates: true }), ...updates,
    prisma.etsyRadarShop.createMany({ data: names.map((shopName) => ({ shopName })), skipDuplicates: true }),
    prisma.etsyRadarShopCategory.createMany({ data: names.map((shopName) => ({ shopName, category: input.category })), skipDuplicates: true })]);
  return ids.length;
}

export async function saveShop(input: z.infer<typeof shop>, now = new Date()) {
  if ("missing" in input) { const result = await prisma.etsyRadarShop.updateMany({ where: { shopName: input.shopName }, data: { checkedAt: now } }); return result.count; }
  const old = await prisma.etsyRadarShop.findUnique({ where: { shopName: input.shopName } });
  const openedYear = input.openedYear ?? old?.openedYear ?? null;
  const day = now.toISOString().slice(0, 10);
  await prisma.etsyRadarShopDay.upsert({ where: { shopName_day: { shopName: input.shopName, day } }, create: { shopName: input.shopName, day, totalSales: input.totalSales }, update: { totalSales: input.totalSales } });
  const days = await prisma.etsyRadarShopDay.findMany({ where: { shopName: input.shopName, day: { gte: new Date(now.getTime() - 29 * 86400000).toISOString().slice(0, 10) } }, orderBy: { day: "asc" } });
  const dailySales = dailySalesFromDays(days);
  await prisma.etsyRadarShop.upsert({ where: { shopName: input.shopName }, create: { shopName: input.shopName, totalSales: input.totalSales, rating: input.rating, reviewCount: input.reviewCount, location: input.location, openedYear, dailySales, yearSales: yearSalesOf({ totalSales: input.totalSales, openedYear, dailySales }, now), youngFast: isYoungFast({ openedYear, dailySales }, now), checkedAt: now },
    update: { totalSales: input.totalSales, rating: input.rating ?? old?.rating ?? null, reviewCount: input.reviewCount ?? old?.reviewCount ?? null, location: input.location ?? old?.location ?? null, openedYear, dailySales, yearSales: yearSalesOf({ totalSales: input.totalSales, openedYear, dailySales }, now), youngFast: isYoungFast({ openedYear, dailySales }, now), checkedAt: now } });
  return 1;
}
