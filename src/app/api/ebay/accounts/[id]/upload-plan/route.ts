import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";

// null = "Önerilene dön" (öneriyi takip et); sayı = elle günlük limit
const bodySchema = z.object({
  dailyUploadLimit: z.number().int().min(1).max(500).nullable(),
});

/**
 * Mağazanın günlük yükleme tavanını kaydeder (EbayAccount.dailyUploadLimit).
 * Yalnız kullanıcının KENDİ mağazası: sahiplik updateMany'nin where'inde (IDOR yok).
 */
export const PATCH = requireAuth(async (req, { userId, params }) => {
  try {
    const { id } = await params;
    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: "Geçersiz günlük limit (1-500 ya da boş)" }, { status: 400 });
    }

    const res = await prisma.ebayAccount.updateMany({
      where: { id, userId },
      data: { dailyUploadLimit: parsed.data.dailyUploadLimit },
    });
    if (res.count === 0) {
      return NextResponse.json({ error: "eBay hesabı bulunamadı veya erişim yetkiniz yok" }, { status: 404 });
    }
    return NextResponse.json({ ok: true, dailyUploadLimit: parsed.data.dailyUploadLimit });
  } catch (err) {
    console.error("[ebay/accounts/:id/upload-plan PATCH]", err);
    return NextResponse.json({ error: "Sunucu hatası" }, { status: 500 });
  }
});
