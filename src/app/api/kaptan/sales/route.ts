// GET /api/kaptan/sales?market=all|etsy|ebay|amazon|shopify|general
// Satış Havuzu: bugünkü kutular, elimdeki numaralar (tam telefon), havuz (MASKELİ), admin için üstlenilenler.
import { NextResponse } from "next/server";
import { requireKaptan } from "@/lib/kaptan/access";
import { listAllClaimed, listMine, listPool } from "@/lib/kaptan/sales";
import { getTodayTiles } from "@/lib/kaptan/sales-stats";
import { marketFilterSchema } from "@/lib/kaptan/sales-core";

export const GET = requireKaptan(async (req, { userId, role }) => {
  const market = marketFilterSchema.safeParse(req.nextUrl.searchParams.get("market") ?? undefined);
  if (!market.success) return NextResponse.json({ error: "Geçersiz pazar filtresi" }, { status: 400 });

  const [today, mine, pool, adminClaimed] = await Promise.all([
    getTodayTiles(userId),
    listMine(userId),
    listPool(market.data),
    role === "admin" ? listAllClaimed() : Promise.resolve(null),
  ]);
  return NextResponse.json({ role, today, mine, pool, adminClaimed }, { headers: { "Cache-Control": "no-store" } });
});
