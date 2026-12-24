import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/api-helpers";
import { queueReviews, reviewProductIdSchema } from "@/lib/etsy/radar-review";

const schema = z.object({ productIds: z.array(reviewProductIdSchema).min(1).max(60) });

export const POST = requireAdmin(async (request, ctx) => {
  const { id } = await ctx.params;
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: "Araştırma bulunamadı" }, { status: 404 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });
  try {
    const result = await queueReviews(ctx.userId, id, parsed.data.productIds);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ data: { queued: result.queued } });
  } catch (error) {
    console.error("Etsy radar yorumları sıraya alınamadı", error);
    return NextResponse.json({ error: "Yorumlar istenemedi" }, { status: 500 });
  }
});
