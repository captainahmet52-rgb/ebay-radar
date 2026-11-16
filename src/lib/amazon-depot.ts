/**
 * AmazonBot depo repository — Radar projesinden (urun-radari) POST edilen KAZANAN
 * ürünleri kalıcı AmazonDepotProduct'a yazar.
 *
 * MİMARİ: Keşif + skorlama (AliExpress'ten ürün bulma) artık RADAR projesinde
 * (eBay radarındaki gibi). Bu proje SADECE alım + yükleme + işletme yapar; burası
 * eBay tarafındaki src/app/api/depot/intake'in Amazon ikizidir — sadece kalıcılaştırma.
 */

import { prisma } from "@/lib/prisma";
import { runBatched, DB_CONCURRENCY } from "@/lib/batch";

import type { DemandEvidence } from "@/lib/shopify/why-product";

/** Radar'ın gönderdiği kazanan ürün (skorlanmış, marka-güvenli). Doğrulama şeması: lib/amazon-depot-intake.ts */
export interface AmazonDepotIntakeItem {
  aliId: string;
  title: string;
  category?: string | null;
  brand?: string | null;
  imageUrl?: string | null;
  aliCostUsd: number;
  aliShippingUsd: number;
  aliOrders: number;
  aliRating: number;
  // Amazon tarafı sinyalleri (Keepa bağlıysa gelir; yoksa null)
  amazonBsr?: number | null;
  amazonSalesEst?: number | null;
  amazonSellerCount?: number | null;
  amazonSoldByAmazon?: boolean;
  radarScore: number;
  // amazon = Amazon SP-API oto-yükleme adayı | shopify = SADECE Shopify
  // deposunda görünür, Amazon'a hiç yüklenmez. Eski Radar payload'ları bu
  // alanı göndermeyebilir — "amazon" varsayılır (önceki davranışla aynı).
  sourceChannel?: "amazon" | "shopify";
  // "Neden bu ürün?" kanıtı (viral keşiften gelen ürünlerde)
  demandEvidence?: DemandEvidence[];
  searchQuery?: string;
}

/**
 * Radar'dan gelen kazananları depoya upsert eder (aliId bazlı). Var olanın sinyalleri
 * + skoru tazelenir; yenisi "active" eklenir. Ölçek: sınırlı eş zamanlı partiler
 * (100K standardı — bağlantı havuzunu boğmaz).
 */
export async function upsertAmazonDepotProducts(
  items: AmazonDepotIntakeItem[]
): Promise<{ saved: number; savedIds: string[]; failedIds: string[] }> {
  // Ürün başına hata yakalanır: tek kaydın DB hatası tüm partiyi düşürmesin ve
  // Radar hangi ürünlerin GERÇEKTEN kaydedildiğini bilsin (kaydedilmeyeni tekrar dener).
  const results = await runBatched(items, DB_CONCURRENCY, async (it) => {
    try {
      await upsertOne(it);
      return { aliId: it.aliId, ok: true };
    } catch (err) {
      console.error(`[amazon-depot] upsert hatası aliId=${it.aliId}:`, err instanceof Error ? err.message : err);
      return { aliId: it.aliId, ok: false };
    }
  });
  const savedIds = results.filter((r) => r.ok).map((r) => r.aliId);
  const failedIds = results.filter((r) => !r.ok).map((r) => r.aliId);
  return { saved: savedIds.length, savedIds, failedIds };
}

async function upsertOne(it: AmazonDepotIntakeItem): Promise<void> {
  const data = {
    title: it.title,
    category: it.category ?? null,
    brand: it.brand ?? null,
    imageUrl: it.imageUrl ?? null,
    brandSafe: true, // Radar yalnız marka-güvenli/filtreyi geçen ürünleri yollar
    aliCostUsd: it.aliCostUsd,
    aliShippingUsd: it.aliShippingUsd,
    aliOrders: it.aliOrders,
    aliRating: it.aliRating,
    amazonBsr: it.amazonBsr ?? null,
    amazonSalesEst: it.amazonSalesEst ?? null,
    amazonSellerCount: it.amazonSellerCount ?? null,
    amazonSoldByAmazon: it.amazonSoldByAmazon ?? false,
    radarScore: it.radarScore,
    sourceChannel: it.sourceChannel ?? "amazon",
    // Kanıt yalnız gönderildiyse yazılır — sonraki kanıtsız tur eskisini silmesin
    ...(it.demandEvidence && it.demandEvidence.length > 0 ? { demandEvidence: it.demandEvidence } : {}),
    ...(it.searchQuery ? { searchQuery: it.searchQuery } : {}),
    lastScrapedAt: new Date(),
  };
  await prisma.amazonDepotProduct.upsert({
    where: { aliId: it.aliId },
    create: { aliId: it.aliId, status: "active", ...data },
    update: data, // status'a dokunma — duraklatılmışsa kullanıcı/worker yönetir
  });
}
