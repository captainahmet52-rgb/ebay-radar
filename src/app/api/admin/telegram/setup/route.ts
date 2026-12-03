// Admin: Telegram webhook'unu bir kez kurar (bot → /api/telegram/webhook).
// Gerekli env: TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET. Anahtarlar yanıtta/logda yok.
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-helpers";
import { SITE } from "@/lib/site";

export const POST = requireAdmin(async () => {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!token || !secret) {
    return NextResponse.json({ error: "TELEGRAM_BOT_TOKEN ve TELEGRAM_WEBHOOK_SECRET env'de olmalı" }, { status: 400 });
  }
  const res = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url: `${SITE.url}/api/telegram/webhook`, secret_token: secret, allowed_updates: ["message"] }),
    signal: AbortSignal.timeout(15_000),
  });
  const j = (await res.json().catch(() => ({}))) as { ok?: boolean; description?: string };
  if (!res.ok || !j.ok) return NextResponse.json({ error: j.description ?? "Webhook kurulamadı" }, { status: 502 });
  return NextResponse.json({ ok: true });
});
