// GET/PATCH /api/messages/order-messages — alıcıya otomatik sipariş mesajı ayarları.
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import {
  DEFAULT_ORDER_MESSAGES,
  ORDER_MESSAGE_KINDS,
  applyOrderMessagePatch,
  orderMessageProblem,
  parseOrderMessageSettings,
} from "@/lib/ebay/order-messages-core";

const PatchBody = z.object({
  kind: z.enum(ORDER_MESSAGE_KINDS),
  enabled: z.boolean().optional(),
  text: z.string().max(5000).optional(),
});

async function readSettings(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { orderMessages: true } });
  return parseOrderMessageSettings(user?.orderMessages);
}

export const GET = requireAuth(async (_req, { userId }) => {
  try {
    const [settings, counts] = await Promise.all([
      readSettings(userId),
      prisma.orderBuyerMessage.groupBy({
        by: ["kind", "status"],
        where: { order: { userId }, createdAt: { gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) } },
        _count: { _all: true },
      }),
    ]);
    const count = (kind: string, status: string) =>
      counts.find((c) => c.kind === kind && c.status === status)?._count._all ?? 0;
    return NextResponse.json({
      data: Object.fromEntries(
        ORDER_MESSAGE_KINDS.map((kind) => [
          kind,
          {
            enabled: settings[kind].since !== null,
            text: settings[kind].text,
            defaultText: DEFAULT_ORDER_MESSAGES[kind],
            sent30d: count(kind, "sent"),
            failed30d: count(kind, "failed"),
          },
        ])
      ),
    });
  } catch (err) {
    console.error("[order-messages GET]", err instanceof Error ? err.message : "hata");
    return NextResponse.json({ error: "Sunucu hatası" }, { status: 500 });
  }
});

export const PATCH = requireAuth(async (req, { userId }) => {
  const parsed = PatchBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });
  const { kind, enabled, text } = parsed.data;
  if (text !== undefined) {
    const problem = orderMessageProblem(text);
    if (problem) return NextResponse.json({ error: problem }, { status: 400 });
  }
  try {
    const next = applyOrderMessagePatch((await readSettings(userId))[kind], { enabled, text }, new Date());
    // Yalnız bu türün anahtarı birleştirilir: aynı anda başka tür kaydedilirse ezilmez
    await prisma.$executeRaw`UPDATE "User" SET "orderMessages" = COALESCE("orderMessages", '{}'::jsonb) || jsonb_build_object(${kind}::text, ${JSON.stringify(next)}::jsonb) WHERE "id" = ${userId}`;
    return NextResponse.json({ data: { kind, enabled: next.since !== null, text: next.text } });
  } catch (err) {
    console.error("[order-messages PATCH]", err instanceof Error ? err.message : "hata");
    return NextResponse.json({ error: "Kaydedilemedi" }, { status: 500 });
  }
});
