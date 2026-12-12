// POST /api/ebay/accounts/:id/ship-from/test — "Amerika çıkışlı listelemeyi dene".
// Geçici test ilanı yayınlanır, sonuç okunur, ilan HEMEN kapatılıp silinir (ship-from-test.ts).
// Mağaza başına günde en fazla 1 kez (usTestAt). Listing satırı oluşmaz, kotaya girmez.
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { runUsListingTest } from "@/lib/ebay/ship-from-test";

export const POST = requireAuth(async (_req, { userId, params }) => {
  try {
    const { id } = await params;
    const owned = await prisma.ebayAccount.findFirst({ where: { id, userId }, select: { id: true } });
    if (!owned) return NextResponse.json({ error: "eBay hesabı bulunamadı veya erişim yetkiniz yok" }, { status: 404 });

    const outcome = await runUsListingTest(id);
    if (outcome.status === "cooldown") {
      return NextResponse.json({ error: outcome.message, ...outcome }, { status: 429 });
    }
    return NextResponse.json({ ok: true, ...outcome });
  } catch (err) {
    console.error("[ebay/accounts/:id/ship-from/test POST]", err instanceof Error ? err.message : "hata");
    return NextResponse.json({ error: "Test çalıştırılamadı. Biraz sonra tekrar dene." }, { status: 502 });
  }
});
