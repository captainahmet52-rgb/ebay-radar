import { NextResponse } from "next/server";
import { z } from "zod";
import { sellerContext, flowError } from "@/lib/etsy/route-utils";
import { quoteShipping } from "@/lib/etsy/supplier-orders";

const schema = z.object({ typeId: z.string().min(1).max(40) });

/** POST /api/etsy/shop-orders/[id]/quote — seçilen ürün türü için kargo seçenekleri + tedarikçi ücreti. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await sellerContext();
  if (ctx instanceof NextResponse) return ctx;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Ürün türü seç" }, { status: 400 });
  try {
    const { id } = await params;
    return NextResponse.json(await quoteShipping(ctx.profileId, id, parsed.data.typeId));
  } catch (err) {
    return flowError(err, "etsy/shop-orders quote");
  }
}
