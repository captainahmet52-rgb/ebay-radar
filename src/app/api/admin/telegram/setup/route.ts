// Admin: Telegram webhook'unu kurar. Body { bot: "customer" | "ops" } (varsayılan customer).
//   customer → /api/telegram/webhook      (TELEGRAM_BOT_TOKEN + TELEGRAM_WEBHOOK_SECRET)
//   ops      → /api/telegram/ops-webhook  (TELEGRAM_OPS_BOT_TOKEN + TELEGRAM_OPS_WEBHOOK_SECRET)
// Anahtarlar yanıtta/logda yok.
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/api-helpers";
import { SITE } from "@/lib/site";
import { botToken, botWebhookSecret, type TelegramBot } from "@/lib/telegram";

const Body = z.object({ bot: z.enum(["customer", "ops"]).default("customer") });

const WEBHOOK_PATH: Record<TelegramBot, string> = {
  customer: "/api/telegram/webhook",
  ops: "/api/telegram/ops-webhook",
};

const ENV_HINT: Record<TelegramBot, string> = {
  customer: "TELEGRAM_BOT_TOKEN ve TELEGRAM_WEBHOOK_SECRET env'de olmalı",
  ops: "TELEGRAM_OPS_BOT_TOKEN ve TELEGRAM_OPS_WEBHOOK_SECRET env'de olmalı",
};

export const POST = requireAdmin(async (req) => {
  const parsed = Body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });
  const { bot } = parsed.data;

  const token = botToken(bot);
  const secret = botWebhookSecret(bot);
  if (!token || !secret) return NextResponse.json({ error: ENV_HINT[bot] }, { status: 400 });

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: `${SITE.url}${WEBHOOK_PATH[bot]}`, secret_token: secret, allowed_updates: ["message"] }),
      signal: AbortSignal.timeout(15_000),
    });
    const j = (await res.json().catch(() => ({}))) as { ok?: boolean; description?: string };
    if (!res.ok || !j.ok) return NextResponse.json({ error: j.description ?? "Webhook kurulamadı" }, { status: 502 });
    return NextResponse.json({ ok: true, bot });
  } catch {
    return NextResponse.json({ error: "Telegram'a ulaşılamadı" }, { status: 502 });
  }
});
