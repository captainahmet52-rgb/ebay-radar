import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { isCjConfigured } from "@/lib/cj/client";
import { cjSuppliersQueue } from "@/lib/queues";
import {
  MANUAL_SOURCING_DAILY_LIMIT_PER_USER,
  buildSupplierOptions,
  canRequestSourcing,
  sourcingStateOf,
} from "@/lib/cj/sourcing-view";

const DAY_MS = 24 * 60 * 60 * 1000;

async function findOwnedListing(listingId: string, userId: string) {
  return prisma.shopifyListing.findFirst({
    where: { id: listingId, userId },
    select: { productId: true },
  });
}

async function supplierView(depotProductId: string) {
  const product = await prisma.amazonDepotProduct.findUnique({
    where: { id: depotProductId },
    select: {
      aliCostUsd: true,
      aliShippingUsd: true,
      aliStockStatus: true,
      aliStockQty: true,
      shopifySupplierId: true,
      suppliers: {
        where: { provider: "cj" },
        select: {
          id: true,
          costUsd: true,
          shippingUsd: true,
          shippingDays: true,
          fromCountryCode: true,
          stockStatus: true,
          stockQty: true,
          lastCheckedAt: true,
          lastError: true,
        },
      },
      sourcingRequests: { where: { provider: "cj" }, select: { status: true } },
    },
  });
  if (!product) return null;
  const status = product.sourcingRequests[0]?.status ?? null;
  return {
    options: buildSupplierOptions(product, product.suppliers, product.shopifySupplierId),
    sourcing: sourcingStateOf(status),
    canRequest: isCjConfigured() && canRequestSourcing(status),
  };
}

/** GET /api/shopify/listings/[id]/suppliers — ürünün tedarikçi seçenekleri + CJ arama durumu. */
export const GET = requireAuth(async (_req, { userId, params }) => {
  const { id } = await params;
  const listing = await findOwnedListing(id, userId);
  if (!listing) return NextResponse.json({ error: "Ürün bulunamadı" }, { status: 404 });

  const view = await supplierView(listing.productId);
  if (!view) return NextResponse.json({ error: "Depo ürünü bulunamadı" }, { status: 404 });
  return NextResponse.json(view);
});

/** POST /api/shopify/listings/[id]/suppliers — CJ'de bu ürün için tedarikçi aranmasını ister. */
export const POST = requireAuth(async (_req, { userId, params }) => {
  const { id } = await params;
  if (!isCjConfigured()) {
    return NextResponse.json({ error: "Tedarikçi arama henüz açık değil" }, { status: 409 });
  }
  const listing = await findOwnedListing(id, userId);
  if (!listing) return NextResponse.json({ error: "Ürün bulunamadı" }, { status: 404 });

  // CJ'nin günlük arama kotası tüm sistemde ortak — tek satıcı tüketmesin
  // (sırada bekleyenler + son 24 saatte CJ'ye gidenler; updatedAt'i worker da değiştirir)
  const usedToday = await prisma.supplierSourcingRequest.count({
    where: {
      requestedByUserId: userId,
      OR: [{ status: "queued" }, { submittedAt: { gte: new Date(Date.now() - DAY_MS) } }],
    },
  });
  if (usedToday >= MANUAL_SOURCING_DAILY_LIMIT_PER_USER) {
    return NextResponse.json(
      { error: `Günlük arama hakkın doldu (${MANUAL_SOURCING_DAILY_LIMIT_PER_USER}) — yarın tekrar dene` },
      { status: 429 }
    );
  }

  const where = { depotProductId_provider: { depotProductId: listing.productId, provider: "cj" } };
  const existing = await prisma.supplierSourcingRequest.findUnique({ where, select: { status: true } });
  if (existing && !canRequestSourcing(existing.status)) {
    return NextResponse.json({ error: "Bu ürün için arama zaten sürüyor ya da tamamlandı" }, { status: 409 });
  }

  const data = { status: "queued", requestedByUserId: userId, failReason: null, externalRequestId: null };
  if (existing) {
    // Yarış: iki satıcı aynı anda isterse yalnız biri geçer (durum kapısı)
    const res = await prisma.supplierSourcingRequest.updateMany({
      where: { depotProductId: listing.productId, provider: "cj", status: existing.status },
      data,
    });
    if (res.count === 0) return NextResponse.json({ error: "Arama zaten başlatıldı" }, { status: 409 });
  } else {
    try {
      await prisma.supplierSourcingRequest.create({ data: { depotProductId: listing.productId, provider: "cj", ...data } });
    } catch {
      return NextResponse.json({ error: "Arama zaten başlatıldı" }, { status: 409 });
    }
  }

  // Worker'ı hemen dürt (yalnız arama gönderimi); dakikada en fazla bir tetik
  await cjSuppliersQueue
    .add("cj-sourcing-now", { _trigger: "sourcing" }, { jobId: `cj-sourcing-${Math.floor(Date.now() / 60_000)}` })
    .catch(() => {}); // kuyruk erişilemezse 2 saatlik tur zaten gönderir

  const view = await supplierView(listing.productId);
  return NextResponse.json(view ?? { ok: true });
});
