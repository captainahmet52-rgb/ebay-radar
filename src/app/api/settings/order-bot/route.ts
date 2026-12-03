// "Siparişi bot versin" ayarı (kullanıcı başına). Açıkken yeni eBay siparişlerini
// VDS'teki sipariş botu şirketin Amazon hesabıyla verir; Amazon tutarı + $1 cüzdandan.
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { ORDER_BOT_FEE_USD } from "@/lib/order-bot/pricing";

export const GET = requireAuth(async (_req, { userId }) => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { botAutoOrder: true, creditBalanceUsd: true },
  });
  return NextResponse.json({
    data: { enabled: user?.botAutoOrder ?? false, feeUsd: ORDER_BOT_FEE_USD, balanceUsd: user?.creditBalanceUsd ?? 0 },
  });
});

const Body = z.object({ enabled: z.boolean() });

export const PUT = requireAuth(async (req, { userId }) => {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });
  await prisma.user.update({ where: { id: userId }, data: { botAutoOrder: parsed.data.enabled } });
  return NextResponse.json({ ok: true });
});
