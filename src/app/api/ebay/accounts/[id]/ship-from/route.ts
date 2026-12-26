// PATCH /api/ebay/accounts/:id/ship-from {mode: "auto"|"us"|"tr"} — ürünler hangi konumdan listelensin?
// YALNIZ sonraki ilanları etkiler: yayındaki ilanlar kendiliğinden taşınmaz; kargo/iade/ödeme politikaları değişmez.
// Sahiplik where'de (IDOR yok).
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { resolveShipFrom } from "@/lib/ebay/ship-from";

const bodySchema = z.object({ mode: z.enum(["auto", "us", "tr", "own"]) });

export const PATCH = requireAuth(async (req, { userId, params }) => {
  try {
    const { id } = await params;
    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });

    const owned = await prisma.ebayAccount.findFirst({ where: { id, userId }, select: { id: true, marketplace: true, merchantLocationKeyOwn: true } });
    if (!owned) return NextResponse.json({ error: "eBay hesabı bulunamadı veya erişim yetkiniz yok" }, { status: 404 });
    if (parsed.data.mode === "own" && !owned.merchantLocationKeyOwn) return NextResponse.json({ error: "Önce adresini kaydet" }, { status: 400 });

    const updated = await prisma.ebayAccount.update({
      where: { id },
      data: { shipFromMode: parsed.data.mode },
      select: { shipFromMode: true, canListFromUs: true },
    });
    return NextResponse.json({
      ok: true,
      mode: updated.shipFromMode,
      current: resolveShipFrom(updated),
      // "Amerika" seçildi ama test geçmedi → arayüz uyarı gösterir
      warnUnverifiedUs: (updated.shipFromMode === "us" || (updated.shipFromMode === "own" && owned.marketplace === "EBAY_US")) && updated.canListFromUs !== true,
    });
  } catch (err) {
    console.error("[ebay/accounts/:id/ship-from PATCH]", err instanceof Error ? err.message : "hata");
    return NextResponse.json({ error: "Sunucu hatası" }, { status: 500 });
  }
});
