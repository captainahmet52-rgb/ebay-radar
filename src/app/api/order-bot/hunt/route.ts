// GET /api/order-bot/hunt?market=US — kayıp sipariş avı listesi (şirket hesabı).
// Takibi 3 günden uzun gecikmiş, bot/Kaptan'ın verdiği siparişler; bot her birinin
// Amazon sipariş detay sayfasını açar, sonucu orders/[id] {action:"hunt"} ile bildirir.
import { NextRequest, NextResponse } from "next/server";
import { authenticateOrderBot } from "@/lib/extension-auth";
import { huntTasksForBot } from "@/lib/order-bot/lost-hunt";
import { MARKET_REQUIRED_MESSAGE, parseBotMarket } from "@/lib/order-bot/market";

export async function GET(req: NextRequest) {
  const botUserId = await authenticateOrderBot(req);
  if (!botUserId) return NextResponse.json({ error: "Bot anahtarı geçersiz" }, { status: 401 });
  const market = parseBotMarket(req.nextUrl.searchParams.get("market"));
  if (!market) return NextResponse.json({ error: MARKET_REQUIRED_MESSAGE }, { status: 400 });
  return NextResponse.json({ ok: true, tasks: await huntTasksForBot(market) });
}
