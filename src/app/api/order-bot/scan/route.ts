// POST /api/order-bot/scan — botun Amazon "Siparişlerim" taraması.
// Botun Amazon hesabındaki siparişler, botun verdiği (takip bekleyen) ve kontrol
// bekleyen (bot_check) eBay siparişleriyle eşleştirilir:
//   - takip bekleyenler için takip sayfası görevi döner
//   - bot_check sipariş Amazon'da bulunursa "verildi" sayılır (tutar = provizyon)
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { authenticateOrderBot } from "@/lib/extension-auth";
import { matchScan } from "@/lib/extension/scan-match";
import { botScanCandidates, markBotOrderPlaced } from "@/lib/order-bot/service";
import { MARKET_REQUIRED_MESSAGE, parseBotMarket } from "@/lib/order-bot/market";
import { photoTasksForBot } from "@/lib/delivery-photo/service";

const Scanned = z.object({
  amazonOrderId: z.string().regex(/^\d{3}-\d{7}-\d{7}$/),
  orderedAt: z.string().max(60).nullish(),
  shipToName: z.string().max(120).nullish(),
  addressLines: z.array(z.string().max(200)).max(12).optional(),
  trackingUrls: z.array(z.string().max(1000)).max(10).optional(),
  delivered: z.boolean().optional(),
  cancelled: z.boolean().optional(),
  asins: z.array(z.string().regex(/^[A-Z0-9]{10}$/)).max(30).optional(),
});
const Body = z.object({ orders: z.array(Scanned).max(80), market: z.unknown() });

export async function POST(req: NextRequest) {
  const botUserId = await authenticateOrderBot(req);
  if (!botUserId) return NextResponse.json({ error: "Bot anahtarı geçersiz" }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Geçersiz tarama verisi" }, { status: 400 });
  const market = parseBotMarket(parsed.data.market);
  if (!market) return NextResponse.json({ error: MARKET_REQUIRED_MESSAGE }, { status: 400 });

  try {
    const candidates = await botScanCandidates(market);
    const result = matchScan(parsed.data.orders, candidates);
    const checkIds = new Set(candidates.filter((c) => c.managedStatus === "bot_check").map((c) => c.id));

    let recovered = 0;
    for (const link of result.links) {
      if (!checkIds.has(link.orderId)) continue;
      const r = await markBotOrderPlaced(link.orderId, link.amazonOrderId, null);
      if (r.ok) recovered++;
    }

    // Teslim anı: takibi girilmiş bot/Kaptan siparişleri de dahil
    const delivered = parsed.data.orders.filter((o) => o.delivered && !o.cancelled).map((o) => o.amazonOrderId);
    if (delivered.length > 0) {
      await prisma.order.updateMany({
        where: { amazonOrderId: { in: delivered }, placedBy: { in: ["bot", "operator"] }, deliveredAt: null },
        data: { deliveredAt: new Date() },
      });
    }

    return NextResponse.json({
      ok: true,
      scanned: parsed.data.orders.length,
      matched: result.links.length,
      recovered,
      ambiguous: result.ambiguous,
      trackingTasks: result.trackingTasks,
      photoTasks: await photoTasksForBot(parsed.data.orders).catch(() => []),
    });
  } catch (err) {
    console.error("[order-bot/scan]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Sunucu hatası" }, { status: 500 });
  }
}
