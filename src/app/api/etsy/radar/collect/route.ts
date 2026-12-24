import { NextRequest, NextResponse } from "next/server";
import { authenticateOrderBot } from "@/lib/extension-auth";
import { collectPlan, radarCollectSchema, saveSearch, saveShop } from "@/lib/etsy/radar-collect";
import { saveMatch } from "@/lib/etsy/radar-match";

export async function GET(request: NextRequest) {
  try {
    if (!await authenticateOrderBot(request)) return NextResponse.json({ error: "Eklenti anahtarı geçersiz" }, { status: 401 });
    return NextResponse.json(await collectPlan());
  } catch (error) { console.error("Etsy radar planı alınamadı", error); return NextResponse.json({ error: "Radar planı alınamadı" }, { status: 500 }); }
}
export async function POST(request: NextRequest) {
  try {
    if (!await authenticateOrderBot(request)) return NextResponse.json({ error: "Eklenti anahtarı geçersiz" }, { status: 401 });
    const parsed = radarCollectSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Geçersiz radar verisi" }, { status: 400 });
    const saved = parsed.data.type === "match" ? await saveMatch(parsed.data) : parsed.data.type === "search" ? await saveSearch(parsed.data) : await saveShop(parsed.data);
    return NextResponse.json({ ok: true, saved });
  } catch (error) { console.error("Etsy radar verisi kaydedilemedi", error); return NextResponse.json({ error: "Radar verisi kaydedilemedi" }, { status: 500 }); }
}
