import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";

const schema = z.object({ action: z.enum(["approve_loss", "manual"]) });

/**
 * POST /api/shopify/orders/[id]/auto-fulfill — zararına siparişte satıcının kararı:
 *   approve_loss → yine de otomatik ver (zarar koruması bu sipariş için atlanır)
 *   manual       → siparişi kendim vereceğim (otomatik sipariş bu siparişe dokunmaz)
 */
export const POST = requireAuth(async (req, { userId, params }) => {
  const { id } = await params;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });
  }

  const order = await prisma.shopifyOrder.findFirst({
    where: { id, userId, autoFulfillStatus: "loss_review" },
    select: { autoFulfillLossUsd: true },
  });
  if (!order) {
    return NextResponse.json({ error: "Sipariş onay beklemiyor (durumu değişmiş olabilir)" }, { status: 409 });
  }

  // Onay, satıcının GÖRDÜĞÜ zarar tutarına bağlanır (daha büyük zarar yeniden sorulur).
  // Durum + tutar kapısı: bu arada worker yeni bir tutarla güncellediyse onay geçmez.
  const data =
    parsed.data.action === "approve_loss"
      ? { autoFulfillStatus: "pending", autoFulfillApprovedLossUsd: order.autoFulfillLossUsd, autoFulfillError: null }
      : { autoFulfillStatus: "manual", autoFulfillError: "Satıcı siparişi elle vermeyi seçti" };
  const updated = await prisma.shopifyOrder.updateMany({
    where: { id, userId, autoFulfillStatus: "loss_review", autoFulfillLossUsd: order.autoFulfillLossUsd },
    data,
  });
  if (updated.count === 0) {
    return NextResponse.json({ error: "Sipariş onay beklemiyor (durumu değişmiş olabilir)" }, { status: 409 });
  }
  return NextResponse.json({ ok: true, status: data.autoFulfillStatus });
});
