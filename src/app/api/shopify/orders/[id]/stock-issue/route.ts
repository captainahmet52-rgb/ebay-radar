import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { planStockIssueAction } from "@/lib/shopify/stock-issues";
import { refundStockIssueOrder } from "@/lib/shopify/stock-refund";

const schema = z.object({ action: z.enum(["contacted", "resolved", "refund"]) });

/**
 * POST /api/shopify/orders/[id]/stock-issue — stoksuz siparişte satıcının kararı:
 *   contacted → müşteriyle iletişime geçtim (otomatik iade süresi 72 saate uzar, bir kez)
 *   resolved  → çözdüm (müşteri benzer ürünü kabul etti vb. — otomatik iade iptal)
 *   refund    → şimdi iptal + iade et (Shopify'da GERİ ALINAMAZ)
 */
export const POST = requireAuth(async (req, { userId, params }) => {
  const { id } = await params;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });
  }

  const order = await prisma.shopifyOrder.findFirst({
    where: { id, userId },
    select: { id: true, stockIssueStatus: true, stockIssueDeadline: true },
  });
  if (!order) return NextResponse.json({ error: "Sipariş bulunamadı" }, { status: 404 });

  const plan = planStockIssueAction(
    { status: order.stockIssueStatus, deadline: order.stockIssueDeadline },
    parsed.data.action,
    new Date()
  );
  if (!plan.ok) return NextResponse.json({ error: plan.error }, { status: 409 });

  if (plan.needsRefund) {
    const result = await refundStockIssueOrder(order.id, "refunded");
    if (!result.ok) {
      console.error("[shopify/orders/stock-issue] iade başarısız:", result.error);
      return NextResponse.json(
        { error: "İade yapılamadı — Shopify panelinden elle iade et, ekibimiz de bilgilendirildi" },
        { status: 502 }
      );
    }
    if (result.outcome === "already_handled") {
      return NextResponse.json({
        ok: true,
        status: "resolved",
        message: "Sipariş Shopify'da zaten kargolanmış ya da iade edilmiş — iade yapılmadı",
      });
    }
    if (result.outcome === "processing") {
      return NextResponse.json({ ok: true, status: "refunding", message: "İade Shopify'da işleniyor" });
    }
    return NextResponse.json({ ok: true, status: "refunded" });
  }

  // Durum değişmemişse yaz (bu arada otomatik iade/stok dönüşü olduysa ezme)
  const updated = await prisma.shopifyOrder.updateMany({
    where: { id: order.id, userId, stockIssueStatus: order.stockIssueStatus },
    data: { stockIssueStatus: plan.next.status, stockIssueDeadline: plan.next.deadline },
  });
  if (updated.count === 0) {
    return NextResponse.json({ error: "Sipariş durumu az önce değişti — sayfayı yenile" }, { status: 409 });
  }
  return NextResponse.json({ ok: true, status: plan.next.status, deadline: plan.next.deadline });
});
