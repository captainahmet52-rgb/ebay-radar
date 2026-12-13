// GET /api/partner/sales/pool?market=all|ebay|etsy|amazon|shopify|general — havuz (telefon/e-posta MASKELİ)
import { NextResponse } from "next/server";
import { requirePartner } from "@/lib/partner/access";
import { listPool } from "@/lib/kaptan/sales";
import { marketFilterSchema } from "@/lib/kaptan/sales-core";

export const GET = requirePartner(async (req) => {
  const market = marketFilterSchema.safeParse(req.nextUrl.searchParams.get("market") ?? undefined);
  if (!market.success) return NextResponse.json({ error: "Geçersiz pazar filtresi" }, { status: 400 });
  return NextResponse.json(await listPool(market.data), { headers: { "Cache-Control": "no-store" } });
});
