import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { enableTracking, approveAndTrack } from "@/lib/ebay/listing-import";

// approve: true → "review" (şüpheli) ilanı satıcı elle onaylar ve takibe alır ("Onayla ve takibe al").
const bodySchema = z.object({ enabled: z.boolean(), approve: z.boolean().optional() });

// POST /api/ebay/imported-listings/[id]/tracking — bir onaylı ilanın takibini aç/kapat.
// AÇ: matchStatus="confirmed" + ASIN'li ilanlar normalde OTOMATİK takibe girer (verifyMatch);
//     bu uç, otomatik açılamayan/kapatılmış confirmed ilanı yeniden açar. Product + legacy
//     Listing oluşturur, poll tetikler → sistem o ilanın fiyat/stoğunu Amazon'a göre yönetir.
// AÇ + approve: "review" ilanı satıcı elle onaylayıp takibe alır (kota kontrolüyle).
// KAPAT: takibi durdurur, bağlı listing'i duraklatır (silmez).
export const POST = requireAuth(async (req, { userId, params }) => {
  try {
    const { id } = await params;
    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: "enabled (boolean) gerekli" }, { status: 400 });
    }
    const { enabled, approve } = parsed.data;

    const il = await prisma.importedListing.findFirst({
      where: { id, userId }, // tenant izolasyonu
    });
    if (!il) {
      return NextResponse.json({ error: "İlan bulunamadı" }, { status: 404 });
    }

    // ── KAPAT ──
    if (!enabled) {
      await prisma.$transaction(async (tx) => {
        await tx.importedListing.update({
          where: { id: il.id },
          data: { trackingEnabled: false },
        });
        if (il.linkedListingId) {
          await tx.listing.updateMany({
            where: { id: il.linkedListingId },
            data: { status: "paused" },
          });
        }
      });
      return NextResponse.json({ data: { trackingEnabled: false } });
    }

    // ── ONAYLA VE TAKİBE AL ── (yalnız review; satıcı kararı)
    if (enabled && approve) {
      const result = await approveAndTrack(il.id);
      if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
      return NextResponse.json({ data: { trackingEnabled: true, productId: result.productId } });
    }

    // ── AÇ ── (SIFIR HATA: sadece confirmed + ASIN'li. enableTracking aynı koşulu
    // garanti eder + Product/legacy Listing oluşturur + ilk poll'u tetikler.)
    if (il.matchStatus !== "confirmed" || !il.detectedAsin) {
      return NextResponse.json(
        { error: "Sadece ONAYLANMIŞ (confirmed) ve ASIN'li ilanlar takibe alınabilir" },
        { status: 409 }
      );
    }

    const productId = await enableTracking(il.id);
    if (!productId) {
      return NextResponse.json({ error: "Takip açılamadı" }, { status: 409 });
    }

    return NextResponse.json({ data: { trackingEnabled: true, productId } });
  } catch (err) {
    console.error("[ebay/imported-listings/[id]/tracking POST]", err);
    return NextResponse.json({ error: "Sunucu hatası" }, { status: 500 });
  }
});
