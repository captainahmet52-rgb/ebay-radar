// POST /api/order-bot/heartbeat — bot her dakika "buradayım" der (sipariş verirken de).
// Kaptan Paneli botun durumunu buradan görür; 15 dk ses gelmezse "bot durdu" uyarısı gider.
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authenticateOrderBot } from "@/lib/extension-auth";
import { recordBotHeartbeat } from "@/lib/ops/settings";
import { MARKET_REQUIRED_MESSAGE, parseBotMarket } from "@/lib/order-bot/market";

const Body = z.object({ version: z.string().max(20).nullish(), busy: z.boolean().default(false), market: z.unknown() });

export async function POST(req: NextRequest) {
  const botUserId = await authenticateOrderBot(req);
  if (!botUserId) return NextResponse.json({ error: "Bot anahtarı geçersiz" }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });
  const market = parseBotMarket(parsed.data.market);
  if (!market) return NextResponse.json({ error: MARKET_REQUIRED_MESSAGE }, { status: 400 });
  await recordBotHeartbeat(market, parsed.data.version ?? null, parsed.data.busy);
  return NextResponse.json({ ok: true });
}
