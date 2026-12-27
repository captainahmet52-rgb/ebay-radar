// Rotasyonla kapatılan ürünün AYNI mağazaya hemen geri yüklenmesini önlemek için yardımcı.
// ebay-auto-upload aday seçerken bu kümeyi çıkarabilir (o dosya başka modülün; burada yalnız sağlanır).

import { prisma } from "@/lib/prisma";

export const ROTATED_COOLDOWN_DAYS = 90;

/** Bu mağazada son N günde rotasyonla kapatılan ASIN'ler. Üst sınırlı (take). */
export async function recentlyRotatedAsins(
  ebayAccountId: string,
  now: Date = new Date(),
  days = ROTATED_COOLDOWN_DAYS
): Promise<Set<string>> {
  const since = new Date(now.getTime() - days * 24 * 3600 * 1000);
  const rows = await prisma.listing.findMany({
    // eBay'in kaldırdığı ürün süresiz hariç: kural ihlali olabilir
    where: { ebayAccountId, OR: [{ endedReason: "rotation", endedAt: { gte: since } }, { endedReason: "ebay_removed" }] },
    select: { product: { select: { asin: true } } },
    take: 20_000,
  });
  return new Set(rows.map((r) => r.product?.asin).filter((a): a is string => Boolean(a)));
}
