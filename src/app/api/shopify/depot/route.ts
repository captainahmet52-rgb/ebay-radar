import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { calculateShopifyPrice } from "@/lib/shopify/pricing";
import { buildProfitBreakdown, parseDemandEvidence, supplyTrustLine } from "@/lib/shopify/why-product";

/**
 * GET /api/shopify/depot — ORTAK DEPO'nun kullanıcıya açık görünümü.
 * Admin deposundan (GET /api/amazon/depot) farkı: radar istihbaratı (BSR, satıcı
 * sayısı, skor) SIZDIRILMAZ; yalnız seçim için gereken alanlar + önerilen satış
 * fiyatı/kâr + "Neden bu ürün?" kartı (talep kanıtı, tedarik güveni, kâr dökümü) döner. Kullanıcı buradan seçip "Shopify'a Yükle" der.
 */
export const GET = requireAuth(async (req) => {
  const { searchParams } = new URL(req.url);
  const q = (searchParams.get("q") ?? "").trim();
  const page = Math.max(1, parseInt(searchParams.get("page") ?? "1", 10) || 1);
  const PAGE_SIZE = 24;

  const where = {
    status: "active",
    brandSafe: true,
    // NOT: Amazon izi de burada görünür — bu ekran genel ürün deposu (hem
    // Amazon hem Shopify izi burada listelenebilir olarak kalır); dışlanan
    // TEK yön Amazon oto-yükleme/admin ekranının Shopify izini görmemesi
    // (bkz. amazon-auto-upload.ts + api/amazon/depot, 2026-07-22 ayrımı).
    ...(q ? { title: { contains: q, mode: "insensitive" as const } } : {}),
  };

  const [total, products] = await Promise.all([
    prisma.amazonDepotProduct.count({ where }),
    prisma.amazonDepotProduct.findMany({
      where,
      select: {
        id: true,
        title: true,
        imageUrl: true,
        category: true,
        aliCostUsd: true,
        aliShippingUsd: true,
        aliOrders: true,
        aliRating: true,
        aliStockStatus: true,
        demandEvidence: true,
      },
      orderBy: [{ aliOrders: "desc" }, { createdAt: "desc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
  ]);

  return NextResponse.json({
    total,
    page,
    pageSize: PAGE_SIZE,
    products: products.map(({ demandEvidence, ...p }) => {
      const pricing = calculateShopifyPrice(p.aliCostUsd, p.aliShippingUsd);
      return {
        ...p,
        // "Neden bu ürün?" kartı
        why: {
          evidence: parseDemandEvidence(demandEvidence),
          supply: supplyTrustLine(p.aliOrders, p.aliRating),
          profit: buildProfitBreakdown(pricing),
        },
        suggestedPrice: pricing.salePrice,
        // reklam SONRASI net kâr (reklam = tahmini oran; gerçek veri mağazaya yüklenince)
        estimatedProfitUsd: pricing.estimatedProfitUsd,
        adCostUsd: pricing.adCostUsd,
      };
    }),
  });
});
