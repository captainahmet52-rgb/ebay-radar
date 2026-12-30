// Çift ilan: aynı mağazada aynı ürünün birden çok yayındaki AKTİF ilanı.
import { prisma } from "@/lib/prisma";
import { storeName } from "@/lib/store-name";
import { getValidToken } from "@/lib/ebay/oauth";
import { pauseListing } from "@/lib/ebay/inventory";
import { reviseInventoryStatus } from "@/lib/ebay/trading";

export const MAX_CLOSE = 5;
const CLOSE_BUDGET_MS = 9_000; // nginx 15 sn'den önce yanıt dön

/** eBay'de adet 0 (ilan silinmez). Başarısızsa fırlatır. Legacy → Trading, diğerleri → Inventory API. */
export async function zeroEbayStock(l: {
  ebayAccountId: string;
  ebayListingId: string | null;
  ebaySku: string | null;
  isLegacy: boolean;
  ebayAccount: { marketplace: string };
  product: { asin: string };
}): Promise<void> {
  if (l.isLegacy) {
    if (!l.ebayListingId) return; // eBay'de yok
    const token = await getValidToken(l.ebayAccountId);
    const r = await reviseInventoryStatus(token, l.ebayAccount.marketplace, l.ebayListingId, null, 0);
    if (!r.ok) throw new Error(`ReviseInventoryStatus ${r.ack}: ${r.errors.join("; ")}`);
    return;
  }
  if (!l.ebaySku && !l.ebayListingId) return;
  // SKU yedeği worker/jobs/update-listing.ts ile aynı
  await pauseListing(l.ebayAccountId, l.ebaySku ?? `EBAY-${l.product.asin}`);
}

const published = { status: "active", variationGroupId: null, ebayListingId: { not: null } } as const;

export async function findDuplicateGroups(userId: string, page: number, pageSize = 20) {
  const groups = await prisma.$queryRaw<{ ebayAccountId: string; productId: string; total: bigint }[]>`
    SELECT "ebayAccountId", "productId", COUNT(*) OVER() AS total
    FROM "Listing"
    WHERE "userId" = ${userId} AND "status" = 'active' AND "variationGroupId" IS NULL AND "ebayListingId" IS NOT NULL
    GROUP BY "ebayAccountId", "productId"
    HAVING COUNT(*) > 1
    ORDER BY "ebayAccountId", "productId"
    LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`;
  if (groups.length === 0) return { groups: [], total: 0 };

  const listings = await prisma.listing.findMany({
    where: { userId, ...published, OR: groups.map((g) => ({ ebayAccountId: g.ebayAccountId, productId: g.productId })) },
    select: {
      id: true,
      ebayAccountId: true,
      productId: true,
      ebayListingId: true,
      currentPrice: true,
      sales30d: true,
      watchCount: true,
      impressions30d: true,
      createdAt: true,
      product: { select: { asin: true, title: true } },
      ebayAccount: { select: { ebayUserId: true, ebayUsername: true } },
    },
  });
  const counts = await prisma.order.groupBy({
    by: ["listingId"],
    where: { userId, listingId: { in: listings.map((l) => l.id) }, fulfillmentStatus: { not: "cancelled" } },
    _count: { _all: true },
  });
  const orders = new Map(counts.map((c) => [c.listingId, c._count._all]));

  return {
    total: Number(groups[0].total),
    groups: groups.map((g) => {
      const members = listings
        .filter((l) => l.ebayAccountId === g.ebayAccountId && l.productId === g.productId)
        // İlki önerilen "kalsın": satış (30g) → toplam sipariş → izleyen → eski olan
        .sort(
          (a, b) =>
            (b.sales30d ?? 0) - (a.sales30d ?? 0) ||
            (orders.get(b.id) ?? 0) - (orders.get(a.id) ?? 0) ||
            (b.watchCount ?? 0) - (a.watchCount ?? 0) ||
            a.createdAt.getTime() - b.createdAt.getTime()
        );
      return {
        key: `${g.ebayAccountId}:${g.productId}`,
        asin: members[0]?.product.asin ?? "",
        store: members[0] ? storeName(members[0].ebayAccount) : "",
        keepId: members[0]?.id ?? "",
        listings: members.map((l) => ({
          id: l.id,
          title: l.product.title,
          ebayListingId: l.ebayListingId,
          price: l.currentPrice,
          sales30d: l.sales30d,
          watchCount: l.watchCount,
          impressions30d: l.impressions30d,
          createdAt: l.createdAt,
        })),
      };
    }),
  };
}

export type CloseResult =
  | { ok: false; status: number; error: string }
  | { ok: true; closed: string[]; failed: string[] };

/**
 * Seçilenleri eBay'de adet 0 yapıp kapatır. Grubun satırları kilitlenir: eşzamanlı ikinci istek
 * bekler, sonra güncel durumu görür → ikisi birden kapanamaz. keepId asla kapatılmaz.
 *
 * Kuyruk kullanılmaz: update-listing "ended" ilanı atlar ve hata kullanıcıya dönmez. Sıra:
 * önce eBay, başarılıysa DB. Arada çökerse ilan DB'de aktif kalır (tarama adedi geri açabilir,
 * kullanıcı tekrar dener); tersi sırada "kapandı" görünen ilan satışta kalırdı.
 */
export async function closeDuplicates(userId: string, keepId: string, closeIds: string[]): Promise<CloseResult> {
  const keep = await prisma.listing.findFirst({
    where: { id: keepId, userId },
    select: { ebayAccountId: true, productId: true },
  });
  if (!keep) return { ok: false, status: 404, error: "İlan bulunamadı" };

  return prisma.$transaction(
    async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "Listing"
        WHERE "userId" = ${userId} AND "ebayAccountId" = ${keep.ebayAccountId} AND "productId" = ${keep.productId}
          AND "status" = 'active' AND "variationGroupId" IS NULL AND "ebayListingId" IS NOT NULL
        ORDER BY "id"
        FOR UPDATE`;
      const open = new Set(locked.map((r) => r.id));
      if (!open.has(keepId) || closeIds.some((id) => id === keepId || !open.has(id))) {
        return { ok: false as const, status: 409, error: "İlanlar değişmiş, sayfayı yenile" };
      }

      const targets = await tx.listing.findMany({
        where: { id: { in: closeIds }, userId },
        include: { ebayAccount: { select: { marketplace: true } }, product: { select: { asin: true } } },
      });
      // Açık kalanlar: yeni ilanların SKU'su hep EBAY-<asin>, adet 0 kalanı da stok dışı yapabilir
      const staying = await tx.listing.findMany({
        where: { userId, ebayAccountId: keep.ebayAccountId, productId: keep.productId, status: "active", ebayListingId: { not: null }, id: { notIn: closeIds } },
        select: { ebayListingId: true, ebaySku: true, isLegacy: true, product: { select: { asin: true } } },
      });
      const sku = (x: { ebaySku: string | null; product: { asin: string } }) => x.ebaySku ?? `EBAY-${x.product.asin}`;
      const closed: string[] = [];
      const failed: string[] = [];
      const deadline = Date.now() + CLOSE_BUDGET_MS;
      for (const l of targets) {
        if (Date.now() > deadline) {
          failed.push(l.id);
          continue;
        }
        const shared = l.isLegacy ? [] : staying.filter((s) => !s.isLegacy && sku(s) === sku(l));
        if (shared.some((s) => s.ebayListingId !== l.ebayListingId)) {
          failed.push(l.id);
          continue;
        }
        // Kalanla aynı eBay ilanıysa eBay'e dokunma, yalnız DB satırı kapanır
        if (!staying.some((s) => s.ebayListingId === l.ebayListingId)) {
          try {
            await zeroEbayStock(l);
          } catch (err) {
            console.error(`[çift ilan] eBay adet 0 başarısız: ${l.id}`, err);
            failed.push(l.id);
            continue;
          }
        }
        // "ended": tarama geri açmaz ("paused" açılırdı), ürün limiti sayımından düşer
        await tx.listing.update({
          where: { id: l.id },
          data: { status: "ended", endedReason: "duplicate", endedAt: new Date(), currentQty: 0 },
        });
        closed.push(l.id);
      }
      return { ok: true as const, closed, failed };
    },
    { maxWait: 5_000, timeout: 60_000 }
  );
}
