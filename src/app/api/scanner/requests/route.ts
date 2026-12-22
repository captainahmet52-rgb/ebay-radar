// POST /api/scanner/requests — RADAR iş ekler (x-radar-key). {kind, market, values[]}
//   product → ASIN sayfası verisi (fiyat, puan, yorum, marka, satıcı, BSR, görseller…)
//   keyword → Amazon araması (ASIN toplayıcı: trend kelimeleri)
//   ebay_sales → eBay satın alma geçmişi; ebay_search → eBay herkese açık satılmış ilan araması
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { enqueueRequests, radarKeyOk } from "@/lib/scanner/requests";

const Body = z.object({
  kind: z.enum(["product", "keyword", "ebay_sales", "ebay_search"]),
  market: z.enum(["US", "UK"]).default("US"),
  values: z.array(z.string().max(100)).min(1).max(200),
  source: z.enum(["radar", "sold_search"]).default("radar"),
});

export async function POST(req: NextRequest) {
  if (!radarKeyOk(req)) return NextResponse.json({ error: "Yetkisiz" }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });
  const r = await enqueueRequests(parsed.data.kind, parsed.data.market, parsed.data.values, parsed.data.source);
  return NextResponse.json({ ok: true, ...r });
}
