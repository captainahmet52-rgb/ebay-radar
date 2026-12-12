// POST /api/ebay/accounts/:id/recheck — satış limitlerini eBay'den yeniden oku (mağaza başına GÜNDE 1 kez).
// refreshAccountLimitsById: Sell Account privilege + Trading GetUser + öneri; hata kullanıcıya özet döner.
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { consumeOnce } from "@/lib/rate-limit";
import { refreshAccountLimitsById } from "@/lib/ebay/selling-limits";

const DAY_MS = 24 * 60 * 60 * 1000;

export const POST = requireAuth(async (_req, { userId, params }) => {
  try {
    const { id } = await params;
    const account = await prisma.ebayAccount.findFirst({
      where: { id, userId },
      select: { id: true, limitsCheckedAt: true },
    });
    if (!account) return NextResponse.json({ error: "eBay hesabı bulunamadı veya erişim yetkiniz yok" }, { status: 404 });

    if (account.limitsCheckedAt && Date.now() - account.limitsCheckedAt.getTime() < DAY_MS) {
      return NextResponse.json({ error: "Limitler bugün zaten kontrol edildi. Günde 1 kez yenilenebilir." }, { status: 429 });
    }
    // Aynı anda gelen çift tıklamaya karşı kısa kilit
    if (!(await consumeOnce(`recheck-limits:${id}`, 60_000))) {
      return NextResponse.json({ error: "Kontrol zaten sürüyor" }, { status: 429 });
    }

    const r = await refreshAccountLimitsById(id);
    return NextResponse.json({ ok: true, recommendedDailyUpload: r.recommendedDailyUpload, reasonTr: r.reasonTr });
  } catch (err) {
    console.error("[ebay/accounts/:id/recheck POST]", err instanceof Error ? err.message : "hata");
    return NextResponse.json({ error: "Limitler okunamadı. Biraz sonra tekrar dene." }, { status: 502 });
  }
});
