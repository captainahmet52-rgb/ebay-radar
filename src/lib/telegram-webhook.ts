// Telegram bot webhook'larının ortak mantığı (müşteri botu + ekip botu).
// Telegram'ın gizli başlığı (X-Telegram-Bot-Api-Secret-Token) ilgili botun secret'ı ile eşleşmezse
// istek reddedilir. Jeton ASLA loglanmaz. Yalnız özel sohbetler (private) işlenir.
import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { botWebhookSecret, sendTelegram, type TelegramBot } from "@/lib/telegram";
import { consumeLinkToken, isValidLinkToken, type LinkedUser } from "@/lib/telegram-link";

export const EXPIRED_TEXT = "Bu bağlantının süresi dolmuş. Panelde 'Telegram'ı bağla' butonuna tekrar bas.";

const CUSTOMER_LIST = [
  "• eBay alıcı mesajları ve şikâyet/vaka haberleri",
  "• \"Ürün gelmedi\" vakaları",
  "• Mağaza bağlantısı koptu uyarısı",
  "• eBay yükleme limiti uyarıları",
  "• Yeni satış, kayıp sipariş ve bakiye yetersiz uyarıları",
];

const OPERATOR_LIST = [
  "• Takılan sipariş",
  "• CAPTCHA'ya düşen eklenti",
  "• Kapanan bot / çevrimdışı eklenti",
  "• Bekleyen iş ve acil görevler",
];

const ADMIN_EXTRA = ["• Sitede ters giden her şey (acil uyarılar)", "• Akşam özeti"];

const PARTNER_LIST = ["• Yeni müşteri ve komisyon haberleri", "• Hatırlatmalar", "• Akşam koç raporu"];

export function welcomeText(bot: TelegramBot, user: LinkedUser): string {
  let lines: string[];
  if (bot === "customer") {
    lines = CUSTOMER_LIST;
  } else {
    const isStaff = user.role === "operator" || user.role === "admin";
    lines = [];
    if (isStaff || !user.isAffiliate) lines.push(...OPERATOR_LIST);
    if (user.role === "admin") lines.push(...ADMIN_EXTRA);
    if (user.isAffiliate) lines.push(...PARTNER_LIST);
  }
  return ["Bağlandın ✅", "", "Bu sohbete şunlar gelecek:", ...lines].join("\n");
}

export function startHelpText(bot: TelegramBot, chatId: number): string {
  const where = bot === "ops" ? "Lean Automation panelinde (Ayarlar / Bildirimler)" : "Lean Automation panelinde";
  return `Hesabını bağlamak için ${where} 'Telegram'ı bağla' butonuna bas.\n\n(Elle bağlamak istersen sohbet ID'n: ${chatId})`;
}

function secretOk(req: NextRequest, bot: TelegramBot): boolean {
  const expected = botWebhookSecret(bot);
  const got = req.headers.get("x-telegram-bot-api-secret-token");
  if (!expected || !got) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(got);
  return a.length === b.length && timingSafeEqual(a, b);
}

interface TelegramUpdate {
  message?: { chat?: { id?: number; type?: string }; text?: string };
}

export async function handleTelegramWebhook(req: NextRequest, bot: TelegramBot): Promise<NextResponse> {
  if (!secretOk(req, bot)) return NextResponse.json({ ok: false }, { status: 401 });
  const update = (await req.json().catch(() => null)) as TelegramUpdate | null;
  const chat = update?.message?.chat;
  const text = (update?.message?.text ?? "").trim();
  if (!chat?.id || chat.type !== "private") return NextResponse.json({ ok: true });

  const m = /^\/(start|id)(?:@\w+)?(?:\s+(\S+))?/.exec(text);
  if (!m) return NextResponse.json({ ok: true });

  const chatId = String(chat.id);
  const payload = m[1] === "start" ? m[2] : undefined;

  if (payload) {
    const user = isValidLinkToken(payload) ? await consumeLinkToken(payload, chatId, bot) : null;
    await sendTelegram(chatId, user ? welcomeText(bot, user) : EXPIRED_TEXT, bot);
    return NextResponse.json({ ok: true });
  }

  await sendTelegram(chatId, startHelpText(bot, chat.id), bot);
  return NextResponse.json({ ok: true });
}
