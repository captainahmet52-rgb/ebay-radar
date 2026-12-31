// POST /api/extension/orders/[id] — eklentiden sipariş durumu bildirimi.
//   claim    → "siparişi ver"e basıldı: admin havuzundan çıkar (çift satın alma yok)
//   placed   → Amazon siparişi verildi (amazonOrderId)
//   failed   → olmadı: tekrar denenebilir, sipariş admin havuzuna geri döner
//   tracking → Amazon'daki takip no + kargo → eBay'e yüklenir
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { authenticateExtension } from "@/lib/extension-auth";
import { isAmazonTbaNumber, TBA_HOLD_MESSAGE } from "@/lib/carriers";
import { InsufficientWalletError, pushTrackingToEbay, setOrderTracking } from "@/lib/ebay/fulfill-order";
import { isAquilineEnabled } from "@/lib/aquiline";
import { deliverViaAquiline, refreshAquilinePage } from "@/lib/ebay/aquiline-tracking";
import { recordPhotoMiss, saveDeliveryPhoto } from "@/lib/delivery-photo/service";
import { Device, upsertDeviceBuyer } from "@/lib/orders/amazon-buyer";
import { recordHuntResult } from "@/lib/order-bot/lost-hunt";

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("claim") }),
  z.object({
    action: z.literal("placed"),
    amazonOrderId: z.string().regex(/^\d{3}-\d{7}-\d{7}$/),
    device: Device.optional(),
  }),
  z.object({ action: z.literal("failed"), error: z.string().max(300) }),
  z.object({ action: z.literal("tracking"), trackingNumber: z.string().min(8).max(60), carrier: z.string().min(2).max(40), trackingUrl: z.string().max(1000).optional(), html: z.string().max(5_000_000).optional() }),
  z.object({ action: z.literal("tracking_page"), trackingUrl: z.string().max(1000), html: z.string().max(5_000_000) }),
  z.object({
    action: z.literal("delivery_photo"),
    image: z.string().max(4_500_000),
    deliveredLine: z.string().max(200).nullish(),
    location: z.string().max(200).nullish(),
  }),
  z.object({ action: z.literal("delivery_photo_miss") }),
  z.object({
    action: z.literal("hunt"),
    outcome: z.enum(["found", "no_tracking_yet", "missing", "cancelled", "error"]),
    detail: z.string().max(200).nullish(),
  }),
]);

export async function POST(req: NextRequest, { params }: { params: Promise<Record<string, string>> }) {
  const userId = await authenticateExtension(req);
  if (!userId) return NextResponse.json({ error: "Eklenti anahtarı geçersiz" }, { status: 401 });
  const { id } = await params;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });
  const body = parsed.data;

  const order = await prisma.order.findFirst({ where: { id, userId }, select: { id: true } });
  if (!order) return NextResponse.json({ error: "Sipariş bulunamadı" }, { status: 404 });

  switch (body.action) {
    case "claim": {
      // "Siparişi bot versin" açıksa kullanıcı aynı siparişi kendi hesabından da almasın
      const owner = await prisma.user.findUnique({ where: { id: userId }, select: { botAutoOrder: true } });
      if (owner?.botAutoOrder) {
        return NextResponse.json(
          { error: "\"Siparişi bot versin\" açık — bu siparişi bot verecek. Kendin vermek istersen panelde Siparişler'den kapat." },
          { status: 409 }
        );
      }
      // Atomik: yalnız admin havuzundaki / başarısız olmuş sipariş kapılır
      const res = await prisma.order.updateMany({
        where: {
          id,
          userId,
          trackingNumber: null,
          amazonOrderId: null,
          OR: [{ autoOrderStatus: null }, { autoOrderStatus: { in: ["failed", "no_balance", "no_price"] } }],
          AND: [{ OR: [{ managedStatus: "awaiting_admin" }, { managedStatus: null }, { managedStatus: "self_order" }] }],
        },
        data: { autoOrderStatus: "placing", autoOrderError: null, managedStatus: "self_order" },
      });
      if (res.count === 0) {
        return NextResponse.json({ error: "Bu sipariş zaten veriliyor / verilmiş ya da admin tarafından alınıyor" }, { status: 409 });
      }
      return NextResponse.json({ ok: true });
    }
    case "placed":
      await prisma.order.update({
        where: { id },
        data: {
          autoOrderStatus: "placed",
          amazonOrderId: body.amazonOrderId,
          autoOrderedAt: new Date(),
          autoOrderError: null,
          placedBy: "seller",
          placedByUserId: userId,
        },
      });
      // Hesap yazılamasa da "verildi" bildirimi başarılıdır
      if (body.device) {
        await upsertDeviceBuyer(userId, body.device)
          .then((amazonBuyerId) =>
            amazonBuyerId ? prisma.order.updateMany({ where: { id, userId, amazonBuyerId: null }, data: { amazonBuyerId } }) : null
          )
          .catch(() => console.error("[extension/orders] Amazon hesabı yazılamadı", id));
      }
      return NextResponse.json({ ok: true });
    case "hunt":
      await recordHuntResult(id, body.outcome, { userId }, body.detail ?? undefined);
      return NextResponse.json({ ok: true });
    case "failed":
      await prisma.order.updateMany({
        where: { id, userId, autoOrderStatus: "placing" },
        data: { autoOrderStatus: "failed", autoOrderError: body.error, managedStatus: "awaiting_admin" },
      });
      return NextResponse.json({ ok: true });
    case "tracking": {
      // Ham TBA eBay'e giderse sonradan Aquiline numarası girilemez
      if (isAmazonTbaNumber(body.trackingNumber)) {
        await prisma.order.updateMany({
          where: { id, userId, trackingNumber: null },
          data: { amazonTrackingNo: body.trackingNumber.replace(/\s+/g, "") },
        });
        if (isAquilineEnabled() && body.html && body.trackingUrl) {
          try {
            const result = await deliverViaAquiline(id, userId, { trackingUrl: body.trackingUrl, html: body.html });
            return NextResponse.json({ ok: true, ...result });
          } catch (err) {
            if (err instanceof InsufficientWalletError) return NextResponse.json({ error: "Takip numarası için bakiye yetersiz (0,30 $)", needTopUp: true }, { status: 402 });
            console.error("[extension/orders] takip yüklenemedi", id, err instanceof Error ? err.message : String(err));
            return NextResponse.json({ error: err instanceof Error ? err.message : "Aquiline takibi yüklenemedi" }, { status: 400 });
          }
        }
        return NextResponse.json({ error: TBA_HOLD_MESSAGE }, { status: 409 });
      }
      try {
        await setOrderTracking(id, userId, body.trackingNumber, body.carrier);
        const pushed = await pushTrackingToEbay(id);
        return NextResponse.json({ ok: true, ...pushed });
      } catch (err) {
        console.error("[extension/orders] takip yüklenemedi", id, err instanceof Error ? err.message : String(err));
        return NextResponse.json({ error: err instanceof Error ? err.message : "Takip yüklenemedi" }, { status: 400 });
      }
    }
    case "tracking_page":
      try {
        const result = await refreshAquilinePage(id, userId, body);
        return NextResponse.json({ ok: true, ...result });
      } catch (err) {
        return NextResponse.json({ error: err instanceof Error ? err.message : "Aquiline sayfası yüklenemedi" }, { status: 400 });
      }
    case "delivery_photo": {
      const ok = await saveDeliveryPhoto(id, body);
      if (!ok) {
        await recordPhotoMiss(id);
        return NextResponse.json({ error: "Geçersiz fotoğraf" }, { status: 400 });
      }
      return NextResponse.json({ ok: true });
    }
    case "delivery_photo_miss":
      await recordPhotoMiss(id);
      return NextResponse.json({ ok: true });
  }
}
