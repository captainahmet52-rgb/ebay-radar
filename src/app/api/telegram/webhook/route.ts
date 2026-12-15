// Müşteri botu webhook'u — /start <jeton> ile sohbeti hesaba bağlar (mantık: lib/telegram-webhook).
import { NextRequest } from "next/server";
import { handleTelegramWebhook } from "@/lib/telegram-webhook";

export async function POST(req: NextRequest) {
  return handleTelegramWebhook(req, "customer");
}
