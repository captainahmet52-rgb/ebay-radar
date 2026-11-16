import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { isCjConfigured } from "@/lib/cj/client";
import { autoUploadSettingsSchema } from "@/lib/shopify/auto-upload";
import { shopifyAutoUploadQueue } from "@/lib/queues";
import { z } from "zod";

const patchSchema = z
  .object({
    // Meta Pixel ID — yalnız rakam (Meta formatı), null = kaldır
    metaPixelId: z.string().regex(/^\d{5,20}$/).nullable().optional(),
    // Otomatik sipariş (CJ) — sipariş tutarı satıcının bakiyesinden düşer
    autoFulfillEnabled: z.boolean().optional(),
    // Meta zarar koruması (siparişsiz/zararına harcayan kampanyayı otomatik durdurur)
    metaAutoStopLosers: z.boolean().optional(),
  })
  // Otomatik ürün akışı ayarları (açık/kapalı + kurallar)
  .merge(autoUploadSettingsSchema)
  .refine((d) => Object.values(d).some((v) => v !== undefined), {
    message: "Değiştirilecek alan yok",
  });

/** PATCH /api/shopify/accounts/[id] — hesap ayarları (Meta Pixel ID, otomatik sipariş, otomatik ürün akışı). */
export const PATCH = requireAuth(async (req, { userId, params }) => {
  const { id } = await params;

  const body = await req.json().catch(() => null);
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Geçersiz ayar — değerleri kontrol et" }, { status: 400 });
  }

  const account = await prisma.shopifyAccount.findFirst({ where: { id, userId } });
  if (!account) {
    return NextResponse.json({ error: "Mağaza bulunamadı veya erişim yetkiniz yok" }, { status: 404 });
  }

  const { metaPixelId, autoFulfillEnabled, metaAutoStopLosers, ...autoUpload } = parsed.data;
  if (autoFulfillEnabled && !isCjConfigured()) {
    return NextResponse.json({ error: "Otomatik sipariş henüz açılamıyor — tedarikçi bağlantısı kurulmadı" }, { status: 409 });
  }

  // Meta zarar koruması: 409 kontrollerinden SONRA yazılır (yarım kayıt olmasın)
  if (metaAutoStopLosers !== undefined) {
    const meta = await prisma.metaAccount.updateMany({
      where: { shopifyAccountId: id, userId },
      data: { autoStopLosers: metaAutoStopLosers },
    });
    if (meta.count === 0) {
      return NextResponse.json({ error: "Önce Meta hesabını bağla" }, { status: 409 });
    }
  }

  // Yalnız gönderilen alanlar değişir (biri değişirken diğeri silinmesin)
  const updated = await prisma.shopifyAccount.update({
    where: { id },
    data: {
      ...(metaPixelId !== undefined ? { metaPixelId } : {}),
      ...(autoFulfillEnabled !== undefined && autoFulfillEnabled !== account.autoFulfillEnabled
        ? {
            autoFulfillEnabled,
            // Açılış anı: yalnız bundan sonraki siparişler otomatik verilir
            autoFulfillEnabledAt: autoFulfillEnabled ? new Date() : null,
          }
        : {}),
      ...Object.fromEntries(Object.entries(autoUpload).filter(([, v]) => v !== undefined)),
    },
    select: { id: true, metaPixelId: true, autoFulfillEnabled: true, autoUploadEnabled: true },
  });

  // Akış yeni açıldıysa 3 saatlik turu bekletme — bu mağaza için hemen bir tur
  if (autoUpload.autoUploadEnabled && !account.autoUploadEnabled) {
    await shopifyAutoUploadQueue
      .add("shopify-auto-upload", { shopifyAccountId: id }, { jobId: `shopify-auto-upload-now-${id}-${Date.now()}` })
      .catch((err: unknown) => console.warn("[shopify-accounts] otomatik akış turu kuyruğa eklenemedi:", err));
  }

  return NextResponse.json({ ok: true, account: updated });
});

/** DELETE /api/shopify/accounts/[id] — mağaza bağlantısını kaldırır. */
export const DELETE = requireAuth(async (_req, { userId, params }) => {
  const { id } = await params;

  const account = await prisma.shopifyAccount.findFirst({ where: { id, userId } });
  if (!account) {
    return NextResponse.json({ error: "Mağaza bulunamadı veya erişim yetkiniz yok" }, { status: 404 });
  }

  await prisma.shopifyAccount.delete({ where: { id } });
  return NextResponse.json({ ok: true });
});
