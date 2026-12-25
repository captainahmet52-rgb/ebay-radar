// Kullanıcının kendi hesabını silmesi (KVKK md. 7/11). Geri dönüşü yoktur.
import { unlink } from "node:fs/promises";
import path from "node:path";
import { createIfNotDuplicate } from "@/lib/admin-notify";
import { etsyMediaDir } from "@/lib/etsy/media";
import { kaptanRoleOf } from "@/lib/kaptan/access";
import { prisma } from "@/lib/prisma";

const MEDIA_URL = /\/api\/etsy\/media\/([0-9a-f-]{36}\.(?:jpg|png|webp))$/;

export interface DeletionStatus {
  /** Ekip, tedarikçi ve partner hesabı: para ve iş kaydı bağlı, elle kapatılır. */
  staff: boolean;
  /** Alıcısı ödemiş, henüz kargolanmamış siparişler: silinirse alıcı ortada kalır. */
  openOrders: number;
  activeListings: number;
  balanceUsd: number;
}

export async function deletionStatus(userId: string): Promise<DeletionStatus | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true, isAffiliate: true, creditBalanceUsd: true },
  });
  if (!user) return null;
  const [kaptan, ebay, amazon, shopify, etsy, activeListings] = await Promise.all([
    kaptanRoleOf(userId),
    prisma.order.count({ where: { userId, shippedAt: null, fulfillmentStatus: { notIn: ["cancelled", "fulfilled"] } } }),
    prisma.amazonOrder.count({ where: { userId, status: "unshipped" } }),
    prisma.shopifyOrder.count({
      where: { userId, trackingNumber: null, OR: [{ cjOrderId: { not: null } }, { autoFulfillStatus: { in: ["pending", "placing"] } }] },
    }),
    prisma.etsySupplierOrder.count({ where: { sellerUserId: userId, status: { notIn: ["shipped", "cancelled"] } } }),
    prisma.listing.count({ where: { userId, status: "active" } }),
  ]);
  return {
    staff: Boolean(kaptan) || user.role !== "user" || user.isAffiliate,
    openOrders: ebay + amazon + shopify + etsy,
    activeListings,
    balanceUsd: user.creditBalanceUsd,
  };
}

/** Yetki, şifre ve açık sipariş kontrolü çağırana aittir. */
export async function deleteAccount(userId: string): Promise<void> {
  const [user, products, photos, credits] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { etsyProfileId: true, creditBalanceUsd: true } }),
    prisma.etsyProduct.findMany({ where: { userId }, select: { images: true, etsyListingId: true } }),
    prisma.etsyPhotoProduct.findMany({ where: { userId }, select: { originalUrl: true, sceneUrls: true } }),
    prisma.creditTransaction.aggregate({ where: { userId, amountUsd: { gt: 0 } }, _sum: { amountUsd: true } }),
  ]);
  const listingIds = products.flatMap((p) => (p.etsyListingId ? [p.etsyListingId] : []));
  const urls = [...products.flatMap((p) => p.images), ...photos.flatMap((p) => [p.originalUrl, ...p.sceneUrls])];
  const files = new Set(urls.flatMap((u) => MEDIA_URL.exec(u)?.[1] ?? []));
  const etsy = user.etsyProfileId ? { etsyProfileId: user.etsyProfileId } : null;

  await prisma.$transaction([
    // User'a yabancı anahtarla bağlı olmayan tablolar kendiliğinden silinmez.
    ...(etsy
      ? [
          prisma.etsyShopOrder.deleteMany({ where: etsy }),
          prisma.etsyExtensionPing.deleteMany({ where: etsy }),
          prisma.etsyExtensionKey.deleteMany({ where: etsy }),
        ]
      : []),
    ...(listingIds.length ? [prisma.etsyRankTarget.deleteMany({ where: { own: true, listingId: { in: listingIds } } })] : []),
    prisma.etsyRadarResearch.deleteMany({ where: { userId } }),
    prisma.adminNotification.deleteMany({ where: { userId } }),
    prisma.salesLead.deleteMany({ where: { sourceUserId: userId } }),
    prisma.supplierSourcingRequest.updateMany({ where: { requestedByUserId: userId }, data: { requestedByUserId: null } }),
    prisma.partnerCommission.updateMany({ where: { customerId: userId }, data: { storeLabel: null } }),
    // Mağaza numarası kalır: aynı mağaza ikinci kez ücretsiz deneme alamasın.
    prisma.ebayTrialHistory.updateMany({ where: { userId }, data: { userId: null } }),
    prisma.amazonTrialHistory.updateMany({ where: { userId }, data: { userId: null } }),
    prisma.user.delete({ where: { id: userId } }),
  ]);

  // Kayıt silindi; dosya hatası silmeyi geri almaz, loga düşer.
  for (const file of files) {
    await unlink(path.join(etsyMediaDir(), file)).catch((err: NodeJS.ErrnoException) => {
      if (err.code !== "ENOENT") console.error("[account-deletion] görsel silinemedi:", file, err.code);
    });
  }
  // Kimlik içermez: yalnız muhasebe toplamı.
  await createIfNotDuplicate({
    type: "account_deleted",
    title: "Bir kullanıcı hesabını sildi",
    message: `Toplam cüzdan girişi $${(credits._sum.amountUsd ?? 0).toFixed(2)}, silinen bakiye $${user.creditBalanceUsd.toFixed(2)}.`,
  }).catch((err) => console.error("[account-deletion] bildirim yazılamadı:", err instanceof Error ? err.message : "hata"));
}
