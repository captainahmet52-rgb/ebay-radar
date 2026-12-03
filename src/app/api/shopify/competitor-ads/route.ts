import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { rateLimitAsync } from "@/lib/rate-limit";
import { buildKeyword, normalizeKeyword } from "@/lib/competitor-ads/analyze";
import {
  COMPETITOR_SCAN_PRICE_USD,
  chargeAndCreateScan,
  isCompetitorAdsConfigured,
  startScan,
} from "@/lib/competitor-ads/pipeline";
import { z } from "zod";

export const runtime = "nodejs";
export const maxDuration = 30;

const schema = z.object({
  listingId: z.string().min(1),
  // Boşsa ürünün varsayılan arama terimi kullanılır
  keyword: z.string().max(80).optional(),
});

/**
 * POST /api/shopify/competitor-ads — ABD Meta rakip reklam taraması başlatır.
 * Ücret kredi cüzdanından ATOMİK düşer (yetmezse 402); teknik hata → iade.
 * GET /api/shopify/competitor-ads — kullanıcının taramaları (özet) + fiyat.
 */
export const POST = requireAuth(async (req, { userId }) => {
  if (!isCompetitorAdsConfigured()) {
    return NextResponse.json(
      { error: "Rakip reklam taraması henüz yapılandırılmadı (Apify anahtarı)" },
      { status: 503 }
    );
  }

  const rl = await rateLimitAsync(`competitor-ads:${userId}`, 20, 60 * 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Çok fazla tarama istedin — biraz sonra tekrar dene." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
    );
  }

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });
  }

  const listing = await prisma.shopifyListing.findFirst({
    where: { id: parsed.data.listingId, userId },
    select: { id: true, product: { select: { title: true, searchQuery: true } } },
  });
  if (!listing) {
    return NextResponse.json({ error: "Ürün bulunamadı veya erişim yetkiniz yok" }, { status: 404 });
  }

  const keyword = parsed.data.keyword?.trim()
    ? normalizeKeyword(parsed.data.keyword)
    : buildKeyword(listing.product);
  if (keyword.length < 2) {
    return NextResponse.json({ error: "Arama terimi çok kısa — bir terim yaz" }, { status: 400 });
  }

  const charged = await chargeAndCreateScan(userId, listing.id, keyword);
  if (!charged) {
    return NextResponse.json(
      {
        error: `Kredi bakiyen yetersiz (analiz ücreti $${COMPETITOR_SCAN_PRICE_USD.toFixed(2)}) — canlı destekten kredi yükleyebilirsin.`,
      },
      { status: 402 }
    );
  }

  if (!charged.cached) await startScan(charged.scanId, keyword);
  return NextResponse.json({ ok: true, scanId: charged.scanId }, { status: 201 });
});

export const GET = requireAuth(async (_req, { userId }) => {
  const scans = await prisma.competitorAdScan.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: 30,
    select: {
      id: true,
      keyword: true,
      status: true,
      error: true,
      createdAt: true,
      listing: { select: { id: true, product: { select: { title: true, imageUrl: true } } } },
    },
  });
  return NextResponse.json({
    scans,
    priceUsd: COMPETITOR_SCAN_PRICE_USD,
    configured: isCompetitorAdsConfigured(),
  });
});
