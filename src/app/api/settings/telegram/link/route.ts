// POST /api/settings/telegram/link — { bot: "customer" | "ops" } → { url, expiresAt }.
// Kullanıcı url'yi açar (ya da QR'ı okutur), bot sohbeti hesaba otomatik bağlar.
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/api-helpers";
import { rateLimit } from "@/lib/rate-limit";
import { botToken, botUsername } from "@/lib/telegram";
import { buildStartUrl, canUseOpsBot, createLinkToken, LINK_TOKEN_TTL_MS } from "@/lib/telegram-link";

const Body = z.object({ bot: z.enum(["customer", "ops"]).default("customer") });
const LINK_RATE = { max: 10, windowMs: 60_000 };

export const POST = requireAuth(async (req, { userId }) => {
  const parsed = Body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });
  const { bot } = parsed.data;

  const rl = rateLimit(`tg-link:${userId}`, LINK_RATE.max, LINK_RATE.windowMs);
  if (!rl.allowed) {
    return NextResponse.json({ error: `Çok sık denedin — ${rl.retryAfterSeconds} sn sonra tekrar dene` }, { status: 429 });
  }

  if (bot === "ops" && !(await canUseOpsBot(userId))) {
    return NextResponse.json({ error: "Bu bot yalnız ekip üyeleri içindir" }, { status: 403 });
  }

  const username = botUsername(bot);
  if (!botToken(bot) || !username) {
    return NextResponse.json({ error: "Telegram botu henüz kurulmadı" }, { status: 400 });
  }

  const now = new Date();
  const token = await createLinkToken(userId, bot, now);
  return NextResponse.json({
    url: buildStartUrl(username, token),
    expiresAt: new Date(now.getTime() + LINK_TOKEN_TTL_MS).toISOString(),
  });
});
