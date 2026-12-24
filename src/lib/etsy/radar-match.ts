import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { radarKeyword } from "@/lib/etsy/radar-keywords";
import { chinaSearch, isChinaCategory } from "@/lib/etsy/china-catalog";
import { rankItems } from "@/lib/etsy/match-rank";
import { brandRisk } from "@/lib/etsy/brand-risk";
import { loadVeroBrands } from "@/lib/ebay/vero";
import type { ResearchSource } from "@/types/etsy-radar";

const SOURCE = "aliexpress";
export const matchKeySchema = z.string().regex(/^(\d{5,15}|ara-[a-z-]{2,60}|arastir-[0-9a-f-]{36})$/);
const DROP = new Set(["personalized", "personalised", "custom", "customized", "handmade", "unique", "gift", "gifts", "for", "her", "him", "mom", "dad"]);

export function matchQuery(title: string, fallback: string): string {
  const words = title.split(/[,|–—•/:;()]| - /)[0].replace(/['’]/g, "").replace(/[^\p{L}\p{N} ]/gu, " ")
    .split(/\s+/).filter((word) => word && !DROP.has(word.toLowerCase())).slice(0, 7);
  return words.length < 2 ? fallback : words.join(" ");
}

export async function loadMatch(listingId: string) {
  const match = await prisma.etsyRadarMatch.findUnique({ where: { listingId_source: { listingId, source: SOURCE } }, include: { items: { orderBy: { position: "asc" } } } });
  if (!match?.items?.length) return match;
  const search = chinaSearch(listingId);
  const ranked = search ? rankItems(match.items, search) : match.items;
  const brands = await loadVeroBrands();
  const items = ranked.map((item) => ({ ...item, risk: brandRisk(item.title, brands) }));
  return { ...match, items };
}

async function listingQuery(listingId: string): Promise<string | null> {
  const listing = await prisma.etsyRadarListing.findUnique({ where: { listingId } });
  if (!listing || !isChinaCategory(listing.category)) return null;
  return matchQuery(listing.title, radarKeyword(listing.category, listing.subCategory) ?? listing.title);
}

export async function requestMatch(listingId: string) {
  const query = listingId.startsWith("ara-") ? chinaSearch(listingId)?.query : await listingQuery(listingId);
  if (!query) return null;
  await prisma.etsyRadarMatch.upsert({ where: { listingId_source: { listingId, source: SOURCE } }, create: { listingId, source: SOURCE, query }, update: {} });
  // Bekleyen satıra dokunulmaz; yoksa sıradaki yerini kaybeder.
  await prisma.etsyRadarMatch.updateMany({ where: { listingId, source: SOURCE, status: { not: "pending" } }, data: { status: "pending", query, requestedAt: new Date(), finishedAt: null } });
  return loadMatch(listingId);
}

export async function pendingMatches(sources: ResearchSource[]) {
  const find = (researchId: null | { not: null }) => prisma.etsyRadarMatch.findMany({
    where: { status: "pending", source: { in: sources }, researchId },
    orderBy: { requestedAt: "asc" }, take: 5, select: { id: true, source: true, query: true },
  });
  // Tek ürün araması, 11 ifadelik araştırmanın arkasında beklemesin.
  const single = await find(null);
  return single.length ? single : find({ not: null });
}

export const IMAGE_URL = /^https:\/\/[a-z0-9.-]+\.(alicdn|aliexpress-media)\.com\//;
export const matchItemSchema = z.object({
  productId: z.string().regex(/^\d{6,20}$/), title: z.string().min(1).max(300),
  imageUrl: z.string().max(500).regex(IMAGE_URL).nullable(),
  price: z.number().min(0).max(1e7).nullable(), currency: z.string().regex(/^[A-Z]{3}$/).nullable(),
  soldCount: z.number().int().min(0).max(2_000_000_000).nullable(),
});
export const matchResultSchema = z.object({
  type: z.literal("match"), matchId: z.string().min(1).max(40),
  items: z.array(matchItemSchema).max(60),
});

export async function saveMatch(input: z.infer<typeof matchResultSchema>) {
  const id = input.matchId;
  if (!await prisma.etsyRadarMatch.findUnique({ where: { id }, select: { id: true } })) return 0;
  const items = [...new Map(input.items.map((x) => [x.productId, x])).values()];
  if (!items.length) {
    await prisma.etsyRadarMatch.update({ where: { id }, data: { status: "failed", finishedAt: new Date() } });
    return 0;
  }
  await prisma.$transaction([
    prisma.etsyRadarMatchItem.deleteMany({ where: { matchId: id } }),
    prisma.etsyRadarMatchItem.createMany({ data: items.map((item, position) => ({ ...item, matchId: id, position })) }),
    prisma.etsyRadarMatch.update({ where: { id }, data: { status: "done", finishedAt: new Date() } }),
  ]);
  return items.length;
}
