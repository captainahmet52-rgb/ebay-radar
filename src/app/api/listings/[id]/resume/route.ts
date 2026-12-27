import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { AMAZON_PENDING_MESSAGE, AmazonDataPendingError, readLiveAmazonProduct } from "@/lib/scanner/live-product";
import { calculateEbayPriceForMarket, determineQty } from "@/lib/repricer";
import { resolveExtraCosts, withAdFee } from "@/lib/cross-market";
import { resumeListing } from "@/lib/ebay/inventory";
import { getValidToken } from "@/lib/ebay/oauth";
import { reviseInventoryStatus } from "@/lib/ebay/trading";
import type { StockStatus } from "@/types";
import { resolveMarginRate } from "@/lib/margin-tiers";

/** Yeniden açma: eklentinin son 30 dakikadaki okuması yeterli. */
const RESUME_FRESH_MS = 30 * 60_000;

export const PUT = requireAuth(async (req, { userId, params }) => {
  try {
    const { id } = await params;

    const listing = await prisma.listing.findFirst({
      where: { id, userId },
      include: {
        ebayAccount: true,
        product: true,
        user: {
          select: {
            uploadProfitMarginPct: true,
            uploadMarginTiers: true,
            uploadMinProfitAmount: true,
            ebayIntlFeePct: true,
            ebayFxFeePct: true,
            crossExtraPct: true,
            crossExtraFixed: true,
          },
        },
      },
    });

    if (!listing) {
      return NextResponse.json(
        { error: "Listing bulunamadı veya erişim yetkiniz yok" },
        { status: 404 }
      );
    }

    if (listing.status === "pending_approval") {
      return NextResponse.json(
        { error: "Bu ilan onay bekliyor — Oto-Yükleme sayfasındaki onay listesinden onayla veya reddet" },
        { status: 400 }
      );
    }

    if (listing.endedReason === "duplicate") {
      return NextResponse.json({ error: "Bu ilan çift olduğu için kapatıldı" }, { status: 400 });
    }

    if (listing.endedReason === "ebay_removed") {
      return NextResponse.json({ error: "Bu ilan eBay'de kapandığı için burada açılamaz" }, { status: 400 });
    }

    if (listing.status === "active") {
      return NextResponse.json(
        { error: "Listing zaten aktif" },
        { status: 400 }
      );
    }

    // ABONELİK KAPISI: dondurulmuş (süresi bitmiş) mağazada ilan yeniden AÇILAMAZ —
    // worker o mağazayı takip etmediği için oversell riski doğar.
    if (!listing.ebayAccount?.isActive) {
      return NextResponse.json(
        { error: "Mağaza aboneliği aktif değil — önce paketi yenileyin" },
        { status: 403 }
      );
    }

    // 1. Taze Amazon verisi çek
    let scraperResult;
    try {
      scraperResult = await readLiveAmazonProduct(listing.product.asin, listing.product.amazonMarket ?? "US", {
        since: new Date(Date.now() - RESUME_FRESH_MS),
        source: "listing",
      });
    } catch (err) {
      if (err instanceof AmazonDataPendingError) {
        return NextResponse.json({ error: AMAZON_PENDING_MESSAGE }, { status: 409 });
      }
      console.error("[resume scrape]", err);
      return NextResponse.json(
        { error: "Amazon verisi çekilemedi, tekrar deneyin" },
        { status: 502 }
      );
    }

    if (!scraperResult.price) {
      return NextResponse.json(
        { error: "Amazon fiyatı alınamadı, listing açılamıyor" },
        { status: 400 }
      );
    }

    const qty = determineQty(
      scraperResult.stockStatus as StockStatus,
      scraperResult.stockQty
    );

    if (qty === 0) {
      return NextResponse.json(
        { error: "Amazon stoğu yetersiz, listing açılamıyor" },
        { status: 400 }
      );
    }

    // 2. Yeni fiyat hesapla — eski fiyattan ASLA açma (CLAUDE.md Bölüm 4)
    // Pazar-bazlı (KDV/komisyon/kur) + kullanıcının marjı (yoksa ürün varsayılanı)
    const margin = resolveMarginRate({ listingMarginPct: listing.marginPct, settings: listing.user, amazonCost: scraperResult.price, fallbackRate: listing.product.targetMargin });
    const repricerResult = await calculateEbayPriceForMarket(
      scraperResult.price,
      listing.product.amazonMarket,
      listing.ebaySite,
      listing.product.ebayFeeRate,
      margin,
      withAdFee(resolveExtraCosts(listing.user, listing.product.amazonMarket, listing.ebaySite), listing.ebayAccount),
      listing.user?.uploadMinProfitAmount ?? 0
    );

    // 3. eBay'de fiyat+qty güncelle — SKU (stok) + offerId (fiyat) gerektirir
    if (listing.isLegacy && listing.ebayListingId) {
      // İçe aktarılmış ilan: Trading API (Inventory API bunlarda çalışmaz)
      try {
        const token = await getValidToken(listing.ebayAccountId);
        const r = await reviseInventoryStatus(token, listing.ebayAccount.marketplace, listing.ebayListingId, repricerResult.ebayPrice, qty);
        if (!r.ok) throw new Error(`ReviseInventoryStatus ${r.ack}: ${r.errors.join("; ")}`);
      } catch (err) {
        console.error("[resume eBay]", err);
        return NextResponse.json(
          { error: "eBay yeniden açma başarısız" },
          { status: 502 }
        );
      }
    } else if (listing.ebaySku && listing.ebayOfferId) {
      try {
        await resumeListing(
          listing.ebayAccountId,
          listing.ebaySku,
          listing.ebayOfferId,
          qty,
          repricerResult.ebayPrice
        );
      } catch (err) {
        console.error("[resume eBay]", err);
        return NextResponse.json(
          { error: "eBay yeniden açma başarısız" },
          { status: 502 }
        );
      }
    }

    // 4. DB güncelle
    await prisma.product.update({
      where: { id: listing.productId },
      data: {
        amazonPrice: scraperResult.price,
        amazonStockStatus: scraperResult.stockStatus,
        amazonStockQty: scraperResult.stockQty,
        calculatedEbayPrice: repricerResult.ebayPrice,
        lastScrapedAt: new Date(),
      },
    });

    const updated = await prisma.listing.update({
      where: { id },
      data: {
        status: "active",
        currentQty: qty,
        currentPrice: repricerResult.ebayPrice,
      },
    });

    return NextResponse.json(updated);
  } catch (err) {
    console.error("[listings/[id]/resume PUT]", err);
    return NextResponse.json({ error: "Sunucu hatası" }, { status: 500 });
  }
});
