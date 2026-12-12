// GET /api/order-bot/hunt?market=US — kayıp sipariş avı listesi (şirket hesabı).
// Takibi 3 günden uzun gecikmiş, bot/Kaptan'ın verdiği siparişler; bot her birinin
// Amazon sipariş detay sayfasını açar, sonucu orders/[id] {action:"hunt"} ile bildirir.
import { NextRequest, NextResponse } from "next/server";
import { authenticateOrderBot } from "@/lib/extension-auth";
import { huntTasksForBot } from "@/lib/order-bot/lost-hunt";

export async function GET(req: NextRequest) {
  const botUserId = await authenticateOrderBot(req);
  if (!botUserId) return NextResponse.json({ error: "Bot anahtarı geçersiz" }, { status: 401 });
  const market = req.nextUrl.searchParams.get("market") === "UK" ? "UK" : "US";
  return NextResponse.json({ ok: true, tasks: await huntTasksForBot(market) });
}
