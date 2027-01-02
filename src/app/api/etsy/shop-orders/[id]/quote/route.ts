import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/api-helpers";
import { getOrCreateEtsyProfileIdByUserId } from "@/lib/etsy/identity";
import { flowError } from "@/lib/etsy/route-utils";
import { quoteShipping } from "@/lib/etsy/supplier-orders";

const schema = z.object({ typeId: z.string().min(1).max(40) });

/** POST /api/etsy/shop-orders/[id]/quote — seçilen ürün türü için kargo seçenekleri + tedarikçi ücreti. */
export const POST = requireAuth(async (req, { userId, params }) => {
  const profileId = await getOrCreateEtsyProfileIdByUserId(userId);
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Ürün türü seç" }, { status: 400 });
  try {
    const { id } = await params;
    return NextResponse.json(await quoteShipping(profileId, id, parsed.data.typeId));
  } catch (err) {
    return flowError(err, "etsy/shop-orders quote");
  }
});
