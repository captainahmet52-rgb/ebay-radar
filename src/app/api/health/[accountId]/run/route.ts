import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { listingHealthQueue } from "@/lib/queues";
import { consumeOnce } from "@/lib/rate-limit";
import { OAUTH_SCOPE_VERSION } from "@/lib/ebay/oauth";

const HOUR_MS = 60 * 60 * 1000;

// "Şimdi çalıştır": mağaza başına saatte en fazla 1 kez.
export const POST = requireAuth(async (_req, { userId, params }) => {
  try {
    const { accountId } = await params;
    const acc = await prisma.ebayAccount.findFirst({
      where: { id: accountId, userId },
      select: { id: true, isActive: true, oauthScopeVersion: true, rotationLastRunAt: true },
    });
    if (!acc) return NextResponse.json({ error: "Mağaza bulunamadı" }, { status: 404 });
    if (!acc.isActive) return NextResponse.json({ error: "Mağaza aktif değil" }, { status: 409 });
    if (acc.oauthScopeVersion < OAUTH_SCOPE_VERSION) {
      return NextResponse.json(
        { error: "Hesap Kalkanı için mağazayı yeniden bağla (Bağlantıyı Yenile)." },
        { status: 409 }
      );
    }

    const last = acc.rotationLastRunAt?.getTime() ?? 0;
    const waitMs = last + HOUR_MS - Date.now();
    if (waitMs > 0) {
      return NextResponse.json(
        { error: `Bu mağaza için en fazla saatte bir çalıştırılabilir. ${Math.ceil(waitMs / 60000)} dk sonra tekrar dene.` },
        { status: 429 }
      );
    }
    // Aynı anda iki tıklama / iki sekme: atomik kilit
    const fresh = await consumeOnce(`health-run:${acc.id}`, HOUR_MS);
    if (!fresh) {
      return NextResponse.json({ error: "Bu mağaza için çalıştırma zaten sırada veya az önce çalıştı." }, { status: 429 });
    }

    await listingHealthQueue.add(
      "listing-health",
      { ebayAccountId: acc.id, _trigger: "manual" },
      { jobId: `health-run-${acc.id}-${Date.now()}` }
    );
    return NextResponse.json({ data: { queued: true } }, { status: 202 });
  } catch (err) {
    console.error("[health run POST]", err);
    return NextResponse.json({ error: "Sunucu hatası" }, { status: 500 });
  }
});
