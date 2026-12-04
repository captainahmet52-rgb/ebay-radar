import { NextResponse } from "next/server";
import { z } from "zod";
import { rateLimitAsync } from "@/lib/rate-limit";
import { sellerContext, flowError } from "@/lib/etsy/route-utils";
import { payShipping } from "@/lib/etsy/supplier-orders";

const schema = z.object({
  typeId: z.string().min(1).max(40),
  provider: z.string().min(1).max(60),
  service: z.string().min(1).max(80),
});

/** POST /api/etsy/shop-orders/[id]/shipping — kargo ücretini öde, etiketi oluştur. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await sellerContext();
  if (ctx instanceof NextResponse) return ctx;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Kargo seçeneği seç" }, { status: 400 });
  const limit = await rateLimitAsync(`etsy-ship:${ctx.userId}`, 20, 10 * 60 * 1000);
  if (!limit.allowed) return NextResponse.json({ error: "Çok fazla deneme, biraz bekle" }, { status: 429 });
  try {
    const { id } = await params;
    const res = await payShipping({ userId: ctx.userId, etsyProfileId: ctx.profileId, shopOrderId: id, ...parsed.data });
    return NextResponse.json(res);
  } catch (err) {
    return flowError(err, "etsy/shop-orders shipping");
  }
}
