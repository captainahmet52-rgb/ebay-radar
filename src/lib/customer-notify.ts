// Müşteriye (müşteri botundan) giden bildirimler. Metinlerde alıcı adı/adresi gibi PII YOK.
import { prisma } from "@/lib/prisma";
import { SITE } from "@/lib/site";
import { isTelegramConfigured, sendTelegram } from "@/lib/telegram";

export const LOW_BALANCE_NOTICE_GAP_MS = 6 * 3600_000;
export const WALLET_PATH = "/dashboard/wallet";

export function lowBalanceText(context: string, balanceUsd: number, amountDueUsd?: number): string {
  const due =
    typeof amountDueUsd === "number" && Number.isFinite(amountDueUsd) && amountDueUsd > 0 ? ` Gereken: $${amountDueUsd.toFixed(2)}.` : "";
  return `⚠️ Cüzdan bakiyen yetersiz — ${context} yapılamadı. Bakiye: $${balanceUsd.toFixed(2)}.${due} Panelden bakiye yükle: ${SITE.url}${WALLET_PATH}`;
}

/**
 * Bakiyesi yetmediği için bir işlem duran müşteriye Telegram (müşteri botu) uyarısı.
 * Kullanıcı başına en fazla 6 saatte 1 mesaj (atomik "claim": çift worker'da tekrar yok).
 * Telegram bağlı değilse hiçbir şey yapmaz (susturma süresi de başlatılmaz). Hata fırlatmaz.
 */
export async function notifyCustomerLowBalance(userId: string, context: string, amountDueUsd?: number): Promise<boolean> {
  try {
    if (!isTelegramConfigured("customer")) return false;
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { telegramChatId: true, creditBalanceUsd: true },
    });
    if (!user?.telegramChatId) return false;

    const now = new Date();
    const claim = await prisma.user.updateMany({
      where: {
        id: userId,
        OR: [{ lowBalanceNotifiedAt: null }, { lowBalanceNotifiedAt: { lt: new Date(now.getTime() - LOW_BALANCE_NOTICE_GAP_MS) } }],
      },
      data: { lowBalanceNotifiedAt: now },
    });
    if (claim.count === 0) return false;

    return await sendTelegram(user.telegramChatId, lowBalanceText(context, user.creditBalanceUsd ?? 0, amountDueUsd), "customer");
  } catch (err) {
    console.error("[customer-notify] bakiye uyarısı gönderilemedi:", err instanceof Error ? err.message : "hata");
    return false;
  }
}
