import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { isCjConfigured } from "@/lib/cj/client";
import { z } from "zod";

const patchSchema = z
  .object({
    // Meta Pixel ID — yalnız rakam (Meta formatı), null = kaldır
    metaPixelId: z.string().regex(/^\d{5,20}$/).nullable().optional(),
    // Otomatik sipariş (CJ) — sipariş tutarı satıcının bakiyesinden düşer
    autoFulfillEnabled: z.boolean().optional(),
  })
  .refine((d) => d.metaPixelId !== undefined || d.autoFulfillEnabled !== undefined, {
    message: "Değiştirilecek alan yok",
  });

/** PATCH /api/shopify/accounts/[id] — hesap ayarları (Meta Pixel ID, otomatik sipariş). */
export const PATCH = requireAuth(async (req, { userId, params }) => {
  const { id } = await params;

  const body = await req.json().catch(() => null);
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Geçersiz ayar (Pixel ID yalnız rakam olmalı)" }, { status: 400 });
  }

  const account = await prisma.shopifyAccount.findFirst({ where: { id, userId } });
  if (!account) {
    return NextResponse.json({ error: "Mağaza bulunamadı veya erişim yetkiniz yok" }, { status: 404 });
  }

  const { metaPixelId, autoFulfillEnabled } = parsed.data;
  if (autoFulfillEnabled && !isCjConfigured()) {
    return NextResponse.json({ error: "Otomatik sipariş henüz açılamıyor — tedarikçi bağlantısı kurulmadı" }, { status: 409 });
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
    },
    select: { id: true, metaPixelId: true, autoFulfillEnabled: true },
  });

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
