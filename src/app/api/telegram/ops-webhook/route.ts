// Ekip botu (Kaptan / partner / sahip) webhook'u — TELEGRAM_OPS_WEBHOOK_SECRET ile doğrulanır.
import { NextRequest } from "next/server";
import { handleTelegramWebhook } from "@/lib/telegram-webhook";

export async function POST(req: NextRequest) {
  return handleTelegramWebhook(req, "ops");
}
