// PATCH /api/ebay/accounts/:id/ads {adsEnabled, adRatePct?} — Promoted Listings Standard aç/kapat + oran (2–15).
// Oran değişimi YALNIZ yeni eklenecek reklamlara uygulanır; kapatınca yeni reklam eklenmez, mevcutlar silinmez.
// Sahiplik where'de (IDOR yok). Reklam izni (sell.marketing, oauthScopeVersion >= 2) yoksa açılamaz.
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { ebayAdsQueue } from "@/lib/queues";
import { ADS_MIN_SCOPE_VERSION, AD_RATE_MAX, AD_RATE_MIN, validateAdRate } from "@/lib/ebay/marketing-core";

const bodySchema = z.object({
  adsEnabled: z.boolean(),
  adRatePct: z.number().optional(),
});

export const PATCH = requireAuth(async (req, { userId, params }) => {
  try {
    const { id } = await params;
    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });

    let rate: number | undefined;
    if (parsed.data.adRatePct !== undefined) {
      const valid = validateAdRate(parsed.data.adRatePct);
      if (valid === null) {
        return NextResponse.json({ error: `Reklam oranı ${AD_RATE_MIN} ile ${AD_RATE_MAX} arasında olmalı` }, { status: 400 });
      }
      rate = valid;
    }

    const account = await prisma.ebayAccount.findFirst({
      where: { id, userId },
      select: { id: true, oauthScopeVersion: true },
    });
    if (!account) return NextResponse.json({ error: "eBay hesabı bulunamadı veya erişim yetkiniz yok" }, { status: 404 });
    if (parsed.data.adsEnabled && account.oauthScopeVersion < ADS_MIN_SCOPE_VERSION) {
      return NextResponse.json({ error: "Reklam için mağazayı yeniden bağla (yeni eBay izni gerekiyor)" }, { status: 409 });
    }

    const updated = await prisma.ebayAccount.update({
      where: { id },
      data: { adsEnabled: parsed.data.adsEnabled, ...(rate !== undefined ? { adRatePct: rate } : {}) },
      select: { adsEnabled: true, adRatePct: true },
    });

    // Açılınca ilk eşitleme beklemeden başlasın (kuyruk hatası isteği bozmaz; günlük iş zaten alır)
    if (updated.adsEnabled) {
      const day = new Date().toISOString().slice(0, 10);
      await ebayAdsQueue
        .add("ebay-ads", { ebayAccountId: id, _trigger: "toggle" }, { jobId: `ebay-ads-now-${id}-${day}` })
        .catch((e) => console.error("[ebay/accounts/:id/ads] kuyruğa eklenemedi:", e instanceof Error ? e.message : e));
    }
    return NextResponse.json({ ok: true, ...updated });
  } catch (err) {
    console.error("[ebay/accounts/:id/ads PATCH]", err);
    return NextResponse.json({ error: "Sunucu hatası" }, { status: 500 });
  }
});
