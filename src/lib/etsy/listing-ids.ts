// Yükleme eklentisi ilan listesinde gördüğü numaraları yollar; numarası boş "yüklendi" ürünlere başlıktan eşlenir
// ve ürün Etsy indirim takibine girer.
import { prisma } from "@/lib/prisma";
import { titleKeywords } from "@/lib/etsy/rank";

/** Etsy başlığı 140 karakterde keser. */
const titleKey = (t: string) => t.normalize("NFKC").replace(/\s+/g, " ").trim().slice(0, 140).trim().toLowerCase();

function groupBy<T>(rows: T[], key: (r: T) => string) {
  const map = new Map<string, T[]>();
  for (const r of rows) map.set(key(r), [...(map.get(key(r)) ?? []), r]);
  return map;
}

export async function attachListingIds(storeId: string, listings: { listingId: string; title: string }[]): Promise<number> {
  const products = await prisma.etsyProduct.findMany({ where: { storeId, uploadStatus: "uploaded", etsyListingId: null }, orderBy: { updatedAt: "desc" }, take: 500, select: { id: true, title: true } });
  if (!products.length) return 0;
  const taken = await prisma.etsyProduct.findMany({ where: { etsyListingId: { in: listings.map((l) => l.listingId) } }, select: { etsyListingId: true } });
  const used = new Set(taken.map((t) => t.etsyListingId));
  const seen = groupBy(listings.filter((l) => !used.has(l.listingId)), (l) => titleKey(l.title));
  let saved = 0;
  for (const [key, same] of groupBy(products, (p) => titleKey(p.title))) {
    const match = seen.get(key);
    // Aynı başlıktan birden çok varsa hangisi olduğu bilinemez; yanlış numara yazmaktansa boş kalır
    if (same.length !== 1 || match?.length !== 1) continue;
    const { listingId } = match[0];
    const r = await prisma.etsyProduct.updateMany({ where: { id: same[0].id, etsyListingId: null }, data: { etsyListingId: listingId } });
    if (!r.count) continue;
    await prisma.etsyRankTarget.createMany({ data: [{ listingId, title: same[0].title, own: true, keywords: titleKeywords(same[0].title) }], skipDuplicates: true });
    saved++;
  }
  return saved;
}
