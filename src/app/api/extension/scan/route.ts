// POST /api/extension/scan — eklentinin Amazon "Siparişlerim" taraması.
// Gelen Amazon siparişleri bekleyen eBay siparişleriyle eşleştirilir (bkz.
// src/lib/extension/scan-match.ts); yeni öğrenilen Amazon no'ları kaydedilir ve
// takip sayfası açılacak siparişler geri döner. Elle verilen siparişler de
// böylece admin havuzundan çıkar (çift alım olmaz).
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { authenticateExtension } from "@/lib/extension-auth";
import { isAmazonTbaNumber } from "@/lib/carriers";
import { isAmazonTrackingUrl, matchScan } from "@/lib/extension/scan-match";
import { recomputeOrderProfit } from "@/lib/orders/real-profit";
import { Device, upsertDeviceBuyer } from "@/lib/orders/amazon-buyer";
import { photoTasksForUser } from "@/lib/delivery-photo/service";
import { isAquilineEnabled, isAquilinePageDue } from "@/lib/aquiline";

const AMAZON_ID = /^\d{3}-\d{7}-\d{7}$/;
const MAX_ORDERS = 80;
const CANDIDATE_LIMIT = 300;
const MAX_PAID_TOTAL = 100_000;

const Scanned = z.object({
  amazonOrderId: z.string().regex(AMAZON_ID),
  orderedAt: z.string().max(60).nullish(),
  shipToName: z.string().max(120).nullish(),
  addressLines: z.array(z.string().max(200)).max(12).optional(),
  trackingUrls: z.array(z.string().max(1000)).max(10).optional(),
  delivered: z.boolean().optional(),
  cancelled: z.boolean().optional(),
  total: z.number().positive().optional(),
  asins: z.array(z.string().regex(/^[A-Z0-9]{10}$/)).max(30).optional(),
});

const Body = z.object({
  orders: z.array(Scanned).max(MAX_ORDERS),
  version: z.string().max(20).optional(),
  device: Device.optional(),
});

/** Eşleşen tüm siparişlere (takibi girilmişler dahil) Amazon hesabı, ödenen tutar ve teslim anını yazar. */
async function saveScanDetails(userId: string, orders: z.infer<typeof Scanned>[], device?: z.infer<typeof Device>) {
  const buyerId = device ? await upsertDeviceBuyer(userId, device) : null;
  const live = orders.filter((o) => !o.cancelled);
  if (live.length === 0) return;
  const rows = await prisma.order.findMany({
    where: { userId, amazonOrderId: { in: live.map((o) => o.amazonOrderId) } },
    take: CANDIDATE_LIMIT,
    select: { id: true, amazonOrderId: true, amazonPaidTotal: true, amazonPaidSource: true },
  });
  if (rows.length === 0) return;
  const ids = rows.map((r) => r.id);

  if (buyerId) {
    await prisma.order.updateMany({ where: { id: { in: ids }, userId, amazonBuyerId: null }, data: { amazonBuyerId: buyerId } });
  }
  const delivered = live.filter((o) => o.delivered).map((o) => o.amazonOrderId);
  if (delivered.length > 0) {
    await prisma.order.updateMany({
      where: { userId, amazonOrderId: { in: delivered }, deliveredAt: null },
      data: { deliveredAt: new Date() },
    });
  }

  for (const s of live) {
    // Toplam yalnız tek ürünlü ve tek eBay siparişine bağlı Amazon siparişinde bellidir
    if (s.total === undefined || s.total > MAX_PAID_TOTAL || s.asins?.length !== 1) continue;
    const [row, extra] = rows.filter((r) => r.amazonOrderId === s.amazonOrderId);
    if (!row || extra || row.amazonPaidSource === "manual" || row.amazonPaidTotal === s.total) continue;
    const res = await prisma.order.updateMany({
      // Arada elle girildiyse ezme
      where: { id: row.id, userId, OR: [{ amazonPaidSource: null }, { amazonPaidSource: "scan" }] },
      data: { amazonPaidTotal: s.total, amazonPaidSource: "scan" },
    });
    if (res.count > 0) await recomputeOrderProfit(row.id);
  }
}

export async function POST(req: NextRequest) {
  const userId = await authenticateExtension(req);
  if (!userId) return NextResponse.json({ error: "Eklenti anahtarı geçersiz" }, { status: 401 });

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Geçersiz tarama verisi" }, { status: 400 });
  const { orders } = parsed.data;

  // Adaylar: takibi henüz olmayan, iptal/tamamlanmamış siparişler (admin bir
  // kurye siparişini kendisi alıyorsa — managedStatus purchasing vb. — dokunulmaz)
  const rows = await prisma.order.findMany({
    where: {
      userId,
      trackingNumber: null,
      fulfillmentStatus: { notIn: ["cancelled", "fulfilled"] },
      OR: [{ managedStatus: "awaiting_admin" }, { managedStatus: "self_order" }, { managedStatus: null }],
    },
    orderBy: { createdAt: "desc" },
    take: CANDIDATE_LIMIT,
    select: {
      id: true,
      createdAt: true,
      amazonOrderId: true,
      amazonTrackingNo: true,
      shipToName: true,
      shipToZip: true,
      listing: { select: { product: { select: { asin: true } } } },
    },
  });

  const result = matchScan(
    orders,
    rows.map((r) => ({
      id: r.id,
      createdAt: r.createdAt,
      amazonOrderId: r.amazonOrderId,
      asin: r.listing.product?.asin ?? null,
      shipToName: r.shipToName,
      shipToZip: r.shipToZip,
    }))
  );

  // Yeni öğrenilen bağlar: yarış güvenli — yalnız hâlâ Amazon no'su boşsa yazılır
  let linked = 0;
  for (const l of result.links.filter((x) => x.isNew)) {
    const res = await prisma.order.updateMany({
      where: { id: l.orderId, userId, amazonOrderId: null },
      data: {
        amazonOrderId: l.amazonOrderId,
        autoOrderStatus: "placed",
        autoOrderError: null,
        autoOrderedAt: new Date(),
        managedStatus: "self_order",
      },
    });
    linked += res.count;
  }

  // Ek bilgiler yazılamazsa eşleştirme/takip yine döner
  await saveScanDetails(userId, orders, parsed.data.device).catch((err) =>
    console.error("[extension/scan] ek bilgi yazılamadı", err instanceof Error ? err.name : "hata")
  );

  // TBA kodu zaten alınmış sipariş Aquiline numarası bekliyor; takip sayfasını her turda yeniden açma
  const waitingConversion = isAquilineEnabled() ? new Set<string>() : new Set(rows.filter((r) => isAmazonTbaNumber(r.amazonTrackingNo ?? "")).map((r) => r.id));
  let refreshTasks: { orderId: string; amazonOrderId: string; trackingUrl: string }[] = [];
  if (isAquilineEnabled()) {
    try {
      const liveIds = new Set(orders.filter((o) => !o.cancelled).map((o) => o.amazonOrderId));
      const candidates = await prisma.order.findMany({ where: { userId, carrierCode: "aquiline", fulfillmentStatus: { not: "cancelled" }, amazonOrderId: { in: [...liveIds] } }, take: CANDIDATE_LIMIT, select: { id: true, amazonOrderId: true, ebayFulfillmentId: true, aquilineUploadedAt: true, deliveredAt: true } });
      refreshTasks = candidates.flatMap((o) => {
        const scanned = orders.find((s) => !s.cancelled && s.amazonOrderId === o.amazonOrderId);
        const trackingUrl = scanned?.trackingUrls?.find(isAmazonTrackingUrl);
        return o.amazonOrderId && trackingUrl && isAquilinePageDue(o, new Date()) ? [{ orderId: o.id, amazonOrderId: o.amazonOrderId, trackingUrl }] : [];
      });
    } catch { refreshTasks = []; }
  }

  return NextResponse.json({
    ok: true,
    scanned: orders.length,
    matched: result.links.length,
    linked,
    ambiguous: result.ambiguous,
    trackingTasks: result.trackingTasks.filter((t) => !waitingConversion.has(t.orderId)),
    refreshTasks,
    // Teslim edilmiş siparişlerde kapıdaki teslim fotoğrafı aranır
    photoTasks: await photoTasksForUser(userId, orders).catch(() => []),
  });
}
