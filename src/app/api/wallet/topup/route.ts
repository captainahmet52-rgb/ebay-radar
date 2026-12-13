import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-helpers";
import { rateLimitAsync } from "@/lib/rate-limit";
import { getTopUpProvider, validateTopUpAmount } from "@/lib/payments/topup";

const TOPUP_RATE_MAX = 10;
const TOPUP_RATE_WINDOW_MS = 10 * 60 * 1000;

/**
 * POST /api/wallet/topup { amountUsd }
 * Ödeme sağlayıcısı bağlıysa checkout URL'i döner; değilse 503 NO_PROVIDER.
 * Bakiye YALNIZCA sağlayıcı webhook'u / admin ile artar — bu route bakiyeye dokunmaz.
 */
export const POST = requireAuth(async (req, { userId }) => {
  const limit = await rateLimitAsync(`wallet-topup:${userId}`, TOPUP_RATE_MAX, TOPUP_RATE_WINDOW_MS);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Çok fazla deneme. Biraz sonra tekrar dene." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
    );
  }

  const body = await req.json().catch(() => null);
  const check = validateTopUpAmount((body as { amountUsd?: unknown } | null)?.amountUsd);
  if (!check.ok) {
    return NextResponse.json({ error: check.error, code: "INVALID_AMOUNT" }, { status: 400 });
  }

  const provider = getTopUpProvider();
  if (!provider) {
    return NextResponse.json(
      { error: "Ödeme sistemi henüz bağlı değil", code: "NO_PROVIDER" },
      { status: 503 }
    );
  }

  try {
    const { url } = await provider.createCheckout({ userId, amountUsd: check.amountUsd });
    return NextResponse.json({ url });
  } catch (err) {
    console.error("[wallet/topup POST]", provider.id, err instanceof Error ? err.message : "bilinmeyen hata");
    return NextResponse.json({ error: "Ödeme sayfası oluşturulamadı", code: "PROVIDER_ERROR" }, { status: 502 });
  }
});
