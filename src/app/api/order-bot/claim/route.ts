// POST /api/order-bot/claim — VDS'teki sipariş botu sıradaki siparişi ister.
// Kimlik: admin kullanıcının eklenti anahtarı. Dönen görevde alıcı adresi (PII) var;
// yalnız admin anahtarıyla döner. v2: para burada ÇEKİLMEZ (ödeme sayfasında "charge" ile).
// Her çağrı botun nabzı sayılır (Kaptan Paneli + "bot durdu" uyarısı).
import { NextRequest, NextResponse } from "next/server";
import { authenticateOrderBot } from "@/lib/extension-auth";
import { claimNextBotOrder } from "@/lib/order-bot/service";
import { recordBotHeartbeat } from "@/lib/ops/settings";

export async function POST(req: NextRequest) {
  const botUserId = await authenticateOrderBot(req);
  if (!botUserId) return NextResponse.json({ error: "Bot anahtarı geçersiz (admin hesabının anahtarı olmalı)" }, { status: 401 });
  try {
    await recordBotHeartbeat(req.headers.get("x-bot-version"), false).catch(() => {});
    const task = await claimNextBotOrder();
    return NextResponse.json({ ok: true, task });
  } catch (err) {
    console.error("[order-bot/claim]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Sunucu hatası" }, { status: 500 });
  }
}
