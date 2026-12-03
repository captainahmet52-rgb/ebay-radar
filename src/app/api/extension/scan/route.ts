// POST /api/extension/scan — eklentinin Amazon "Siparişlerim" taraması.
// Gelen Amazon siparişleri bekleyen eBay siparişleriyle eşleştirilir (bkz.
// src/lib/extension/scan-match.ts); yeni öğrenilen Amazon no'ları kaydedilir ve
// takip sayfası açılacak siparişler geri döner. Elle verilen siparişler de
// böylece admin havuzundan çıkar (çift alım olmaz).
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { authenticateExtension } from "@/lib/extension-auth";
import { matchScan } from "@/lib/extension/scan-match";
import { photoTasksForUser } from "@/lib/delivery-photo/service";

const AMAZON_ID = /^\d{3}-\d{7}-\d{7}$/;
const MAX_ORDERS = 80;
const CANDIDATE_LIMIT = 300;

const Scanned = z.object({
  amazonOrderId: z.string().regex(AMAZON_ID),
  orderedAt: z.string().max(60).nullish(),
  shipToName: z.string().max(120).nullish(),
  addressLines: z.array(z.string().max(200)).max(12).optional(),
  trackingUrls: z.array(z.string().max(1000)).max(10).optional(),
  delivered: z.boolean().optional(),
  cancelled: z.boolean().optional(),
  asins: z.array(z.string().regex(/^[A-Z0-9]{10}$/)).max(30).optional(),
});

const Body = z.object({
  orders: z.array(Scanned).max(MAX_ORDERS),
  version: z.string().max(20).optional(),
});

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

  return NextResponse.json({
    ok: true,
    scanned: orders.length,
    matched: result.links.length,
    linked,
    ambiguous: result.ambiguous,
    trackingTasks: result.trackingTasks,
    // Teslim edilmiş siparişlerde kapıdaki teslim fotoğrafı aranır
    photoTasks: await photoTasksForUser(userId, orders).catch(() => []),
  });
}
