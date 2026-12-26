// PATCH /api/orders/[id] — satıcının elle girdiği not, ödenen tutar, Amazon hesabı ve sipariş no.
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { recomputeOrderProfit } from "@/lib/orders/real-profit";

const Body = z
  .object({
    sellerNote: z.string().trim().max(2000).nullable(),
    amazonPaidTotal: z.number().positive().max(100000).nullable(),
    amazonBuyerId: z.string().min(1).max(60).nullable(),
    amazonOrderId: z.string().regex(/^\d{3}-\d{7}-\d{7}$/),
  })
  .partial()
  .refine((b) => Object.values(b).some((v) => v !== undefined));

class PatchError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export const PATCH = requireAuth(async (req, { userId, params }) => {
  const { id } = await params;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });
  const { sellerNote, amazonPaidTotal, amazonBuyerId, amazonOrderId } = parsed.data;

  try {
    // Hepsi ya da hiçbiri: hata fırlarsa transaction geri alınır
    await prisma.$transaction(async (tx) => {
      const order = await tx.order.findFirst({ where: { id, userId }, select: { amazonOrderId: true } });
      if (!order) throw new PatchError("Sipariş bulunamadı", 404);
      if (amazonBuyerId) {
        const buyer = await tx.amazonBuyer.findFirst({ where: { id: amazonBuyerId, userId }, select: { id: true } });
        if (!buyer) throw new PatchError("Amazon hesabı bulunamadı", 404);
      }

      // Aynı numara tekrar gönderildiyse değişiklik yok
      if (amazonOrderId && amazonOrderId !== order.amazonOrderId) {
        if (order.amazonOrderId) throw new PatchError("Bu siparişin Amazon numarası zaten var, değiştirilemez", 409);
        const owner = await tx.user.findUnique({ where: { id: userId }, select: { botAutoOrder: true } });
        if (owner?.botAutoOrder) {
          throw new PatchError("\"Siparişi bot versin\" açık — bu siparişi bot verecek. Kendin vermek istersen panelde Siparişler'den kapat.", 409);
        }
        // Eklentideki "claim" ile aynı koruma (çift alım olmasın)
        const claimed = await tx.order.updateMany({
          where: {
            id,
            userId,
            trackingNumber: null,
            amazonOrderId: null,
            OR: [{ autoOrderStatus: null }, { autoOrderStatus: { in: ["failed", "no_balance", "no_price"] } }],
            AND: [{ OR: [{ managedStatus: "awaiting_admin" }, { managedStatus: null }, { managedStatus: "self_order" }] }],
          },
          data: {
            amazonOrderId,
            autoOrderStatus: "placed",
            autoOrderError: null,
            managedStatus: "self_order",
            autoOrderedAt: new Date(),
            placedBy: "seller",
            placedByUserId: userId,
          },
        });
        if (claimed.count === 0) throw new PatchError("Bu sipariş zaten veriliyor / verilmiş ya da admin tarafından alınıyor", 409);
      }

      const data = {
        ...(sellerNote !== undefined ? { sellerNote: sellerNote || null } : {}),
        ...(amazonPaidTotal !== undefined ? { amazonPaidTotal, amazonPaidSource: amazonPaidTotal === null ? null : "manual" } : {}),
        ...(amazonBuyerId !== undefined ? { amazonBuyerId } : {}),
      };
      if (Object.keys(data).length > 0) await tx.order.update({ where: { id }, data });
    });
  } catch (err) {
    if (err instanceof PatchError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error("[orders PATCH]", err instanceof Error ? err.name : "hata");
    return NextResponse.json({ error: "Sunucu hatası" }, { status: 500 });
  }

  // Kayıt yapıldı; kâr hesabı (kur servisi) düşse de istek başarılı sayılır
  if (amazonPaidTotal !== undefined) {
    await recomputeOrderProfit(id, { clearIfUnknown: amazonPaidTotal === null }).catch((err) =>
      console.error("[orders PATCH] kâr hesaplanamadı", id, err instanceof Error ? err.message : err)
    );
  }
  const data = await prisma.order.findFirst({
    where: { id, userId },
    select: { id: true, sellerNote: true, amazonPaidTotal: true, amazonPaidSource: true, amazonBuyerId: true, amazonOrderId: true, netProfit: true },
  });
  return NextResponse.json({ data });
});
