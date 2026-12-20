// POST /api/order-bot/orders/[id] — botun sipariş sonucu bildirimi.
// Her istekte bot ülkesi (market) zorunlu; siparişin botMarket'ı farklıysa 409 (yazma yok).
//   charge   → ödeme sayfasındaki GERÇEK toplam → kural → para cüzdandan çekilir → {allow}
//              allow=false ise sipariş Kaptan'a döndü; bot "Siparişi ver"e BASMAZ
//   placed   → Amazon siparişi verildi (no) → durum ilerler
//   hunt     → kayıp sipariş avının sonucu
//   failed   → certain=true: "Siparişi ver"e basılmadı → tam iade, admin havuzuna döner
//              certain=false: basıldı ama sonuç okunamadı → kontrol bekler (çift alım yok)
//   tracking → Amazon takip no + kargo → eBay'e yüklenir
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authenticateOrderBot } from "@/lib/extension-auth";
import { prisma } from "@/lib/prisma";
import { chargeBotOrder, markBotOrderFailed, markBotOrderPlaced, recordBotTracking } from "@/lib/order-bot/service";
import { recordHuntResult } from "@/lib/order-bot/lost-hunt";
import { MARKET_REQUIRED_MESSAGE, parseBotMarket } from "@/lib/order-bot/market";
import { recordPhotoMiss, saveDeliveryPhoto } from "@/lib/delivery-photo/service";

const Body = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("charge"),
    totalLocal: z.number().positive().max(100000),
    zipUsed: z.string().trim().max(12).nullish(),
  }),
  z.object({
    action: z.literal("hunt"),
    outcome: z.enum(["found", "no_tracking_yet", "missing", "cancelled", "error"]),
    detail: z.string().max(200).nullish(),
  }),
  z.object({
    action: z.literal("placed"),
    amazonOrderId: z.string().regex(/^\d{3}-\d{7}-\d{7}$/),
    amazonTotalUsd: z.number().positive().max(100000).nullable(),
  }),
  z.object({ action: z.literal("failed"), error: z.string().max(300), certain: z.boolean() }),
  z.object({ action: z.literal("tracking"), trackingNumber: z.string().min(8).max(60), carrier: z.string().max(40) }),
  z.object({
    action: z.literal("delivery_photo"),
    image: z.string().max(4_500_000),
    deliveredLine: z.string().max(200).nullish(),
    location: z.string().max(200).nullish(),
  }),
  z.object({ action: z.literal("delivery_photo_miss") }),
]);

export async function POST(req: NextRequest, { params }: { params: Promise<Record<string, string>> }) {
  const botUserId = await authenticateOrderBot(req);
  if (!botUserId) return NextResponse.json({ error: "Bot anahtarı geçersiz" }, { status: 401 });
  const { id } = await params;
  const raw = (await req.json().catch(() => null)) as { market?: unknown } | null;
  const market = parseBotMarket(raw?.market);
  if (!market) return NextResponse.json({ error: MARKET_REQUIRED_MESSAGE }, { status: 400 });
  const parsed = Body.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });
  const body = parsed.data;

  // Ülke kilidi: sipariş başka ülkenin botuna aitse HİÇBİR işlem yapılmaz (para dahil). Eski kayıt (null) = US.
  const order = await prisma.order.findUnique({ where: { id }, select: { botMarket: true } });
  if (!order) return NextResponse.json({ error: "Sipariş bulunamadı" }, { status: 404 });
  if ((order.botMarket ?? "US") !== market) {
    return NextResponse.json({ error: "Bu sipariş başka ülkenin botuna ait" }, { status: 409 });
  }

  try {
    switch (body.action) {
      case "charge": {
        const r = await chargeBotOrder(id, body.totalLocal, body.zipUsed ?? null);
        return NextResponse.json({ ok: true, ...r });
      }
      case "hunt":
        await recordHuntResult(id, body.outcome, {}, body.detail ?? undefined);
        return NextResponse.json({ ok: true });
      case "placed": {
        const r = await markBotOrderPlaced(id, body.amazonOrderId, body.amazonTotalUsd);
        if (!r.ok) return NextResponse.json({ error: "Sipariş bot tarafından verilmiyor" }, { status: 409 });
        return NextResponse.json({ ok: true, finalChargeUsd: r.finalChargeUsd });
      }
      case "failed": {
        const ok = await markBotOrderFailed(id, body.error, body.certain);
        return ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "Sipariş bot tarafından verilmiyor" }, { status: 409 });
      }
      case "tracking":
        await recordBotTracking(id, body.trackingNumber, body.carrier);
        return NextResponse.json({ ok: true });
      case "delivery_photo":
      case "delivery_photo_miss": {
        // Yalnız botun verdiği siparişler
        const own = await prisma.order.findFirst({ where: { id, botClaimedAt: { not: null } }, select: { id: true } });
        if (!own) return NextResponse.json({ error: "Sipariş bot tarafından verilmedi" }, { status: 404 });
        if (body.action === "delivery_photo_miss" || !(await saveDeliveryPhoto(id, body))) {
          await recordPhotoMiss(id);
          return body.action === "delivery_photo_miss"
            ? NextResponse.json({ ok: true })
            : NextResponse.json({ error: "Geçersiz fotoğraf" }, { status: 400 });
        }
        return NextResponse.json({ ok: true });
      }
    }
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "İşlem yapılamadı" }, { status: 400 });
  }
}
