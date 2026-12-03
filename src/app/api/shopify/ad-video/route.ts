import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { rateLimitAsync } from "@/lib/rate-limit";
import {
  AD_VIDEO_PRICE_USD,
  chargeAndCreateAdJob,
  isAdVideoConfigured,
  startAdVideo,
} from "@/lib/ad-video/pipeline";
import { z } from "zod";

export const runtime = "nodejs";
export const maxDuration = 90; // FAZ 1: senaryo + ses + 4 sahne kuyruğa (~20-40 sn)

const schema = z.object({ listingId: z.string().min(1) });

const JOB_SELECT = {
  id: true,
  status: true,
  step: true,
  voiceText: true,
  videoUrl: true,
  error: true,
  priceUsd: true,
  createdAt: true,
  listing: { select: { id: true, product: { select: { title: true, imageUrl: true } } } },
} as const;

/**
 * POST /api/shopify/ad-video — 4 sahneli reklam videosu üretimi başlatır.
 * Ücret kredi cüzdanından ATOMİK düşer (yetmezse 402); üretim patlarsa iade.
 * GET /api/shopify/ad-video — kullanıcının reklam videoları (en yeni önce).
 */
export const POST = requireAuth(async (req, { userId }) => {
  if (!isAdVideoConfigured()) {
    return NextResponse.json(
      { error: "Video üretim motoru henüz yapılandırılmadı (FAL/ElevenLabs anahtarları)" },
      { status: 503 }
    );
  }

  // Maliyet freni: saatte 10 reklam videosu fazlasıyla yeter
  const rl = await rateLimitAsync(`ad-video:${userId}`, 10, 60 * 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Çok fazla video istedin — biraz sonra tekrar dene." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
    );
  }

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });
  }

  const listing = await prisma.shopifyListing.findFirst({
    where: { id: parsed.data.listingId, userId },
    include: { product: { select: { title: true, imageUrl: true, aliId: true } } },
  });
  if (!listing) {
    return NextResponse.json({ error: "Ürün bulunamadı veya erişim yetkiniz yok" }, { status: 404 });
  }
  if (!listing.product.imageUrl) {
    return NextResponse.json({ error: "Bu ürünün görseli yok — video üretilemez" }, { status: 400 });
  }

  const charged = await chargeAndCreateAdJob(userId, listing.id);
  if (!charged) {
    return NextResponse.json(
      {
        error: `Kredi bakiyen yetersiz (video ücreti $${AD_VIDEO_PRICE_USD.toFixed(2)}) — canlı destekten kredi yükleyebilirsin.`,
      },
      { status: 402 }
    );
  }

  // FAZ 1 await edilir — hata pipeline içinde yakalanır ve iade edilir
  await startAdVideo({
    jobId: charged.jobId,
    productImageUrl: listing.product.imageUrl,
    productTitle: listing.product.title ?? `Ürün ${listing.product.aliId}`,
  });

  return NextResponse.json({ ok: true, jobId: charged.jobId }, { status: 201 });
});

export const GET = requireAuth(async (_req, { userId }) => {
  const jobs = await prisma.adVideoJob.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: JOB_SELECT,
  });
  return NextResponse.json({ jobs, priceUsd: AD_VIDEO_PRICE_USD, configured: isAdVideoConfigured() });
});
