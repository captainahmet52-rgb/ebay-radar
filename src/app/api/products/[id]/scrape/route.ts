import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { AMAZON_PENDING_MESSAGE, AmazonDataPendingError, readLiveAmazonProduct } from "@/lib/scanner/live-product";
import { calculateEbayPriceForMarket, isPriceSpike, determineQty } from "@/lib/repricer";
import { AD_FEE_SELECT, resolveExtraCosts, withAdFee } from "@/lib/cross-market";
import { resolveMarginRate } from "@/lib/margin-tiers";

/** Elle yenileme: eklentinin son 30 dakikadaki okuması yeterli. */
const REFRESH_FRESH_MS = 30 * 60_000;

export const POST = requireAuth(async (req, { userId, params }) => {
  try {
    const { id } = await params;

    const listing = await prisma.listing.findFirst({
      where: { userId, productId: id },
      include: { ebayAccount: { select: AD_FEE_SELECT } },
    });

    if (!listing) {
      return NextResponse.json(
        { error: "Ürün bulunamadı veya erişim yetkiniz yok" },
        { status: 404 }
      );
    }

    const product = await prisma.product.findUnique({ where: { id } });
    if (!product) {
      return NextResponse.json({ error: "Ürün bulunamadı" }, { status: 404 });
    }

    // Uluslararası/çapraz maliyet ayarları (fiyat, yayındaki hesapla tutarlı olsun)
    const userFees = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        uploadProfitMarginPct: true,
        uploadMarginTiers: true,
        uploadMinProfitAmount: true,
        ebayIntlFeePct: true,
        ebayFxFeePct: true,
        crossExtraPct: true,
        crossExtraFixed: true,
      },
    });

    let scraperResult;
    try {
      scraperResult = await readLiveAmazonProduct(product.asin, product.amazonMarket ?? "US", {
        since: new Date(Date.now() - REFRESH_FRESH_MS),
        source: "listing",
      });
    } catch (err) {
      if (err instanceof AmazonDataPendingError) {
        return NextResponse.json({ error: AMAZON_PENDING_MESSAGE }, { status: 409 });
      }
      console.error("[scrape]", err);
      return NextResponse.json(
        { error: "Amazon verisi çekilemedi" },
        { status: 502 }
      );
    }

    const newPrice = scraperResult.price;

    let spikeDetected = false;
    if (product.amazonPrice && newPrice) {
      spikeDetected = isPriceSpike(product.amazonPrice, newPrice);
    }

    // Pazar-duyarlı eBay fiyatı (mağazanın pazarı + para birimi). Tek bir kez hesapla.
    const marketEbayPrice = newPrice
      ? (
          await calculateEbayPriceForMarket(
            newPrice,
            product.amazonMarket,
            listing.ebaySite,
            product.ebayFeeRate,
            resolveMarginRate({ listingMarginPct: listing.marginPct, settings: userFees, amazonCost: newPrice, fallbackRate: product.targetMargin }),
            withAdFee(resolveExtraCosts(userFees, product.amazonMarket, listing.ebaySite), listing.ebayAccount),
            userFees?.uploadMinProfitAmount ?? 0
          )
        ).ebayPrice
      : null;

    const updatedProduct = await prisma.product.update({
      where: { id },
      data: {
        title: scraperResult.title || undefined,
        imageUrl: scraperResult.imageUrl ?? undefined,
        amazonPrice: newPrice ?? undefined,
        amazonStockStatus: scraperResult.stockStatus,
        amazonStockQty: scraperResult.stockQty,
        lastScrapedAt: new Date(),
        calculatedEbayPrice:
          newPrice && !spikeDetected ? marketEbayPrice ?? undefined : undefined,
        pollTier:
          scraperResult.stockStatus === "low" || spikeDetected
            ? "hot"
            : product.pollTier,
      },
    });

    // TENANT SINIRI: Product global (aynı ASIN'i birden çok kullanıcı takip eder) —
    // güncelleme SADECE bu kullanıcının ilanlarına dokunur. Fiyat ayrıca pazara özgü
    // (listing.ebaySite ile hesaplandı), o yüzden fiyat yazımı aynı siteyle sınırlı.
    const qty = determineQty(scraperResult.stockStatus, scraperResult.stockQty);
    if (spikeDetected || qty === 0) {
      await prisma.listing.updateMany({
        where: { userId, productId: id, status: "active" },
        data: { status: "paused", currentQty: 0 },
      });
    } else if (newPrice && marketEbayPrice !== null) {
      await prisma.listing.updateMany({
        where: { userId, productId: id, status: "active", ebaySite: listing.ebaySite },
        data: { currentPrice: marketEbayPrice, currentQty: qty },
      });
    }

    return NextResponse.json({
      product: updatedProduct,
      spikeDetected,
      listingsPaused: spikeDetected || qty === 0,
    });
  } catch (err) {
    console.error("[products/[id]/scrape POST]", err);
    return NextResponse.json({ error: "Sunucu hatası" }, { status: 500 });
  }
});
