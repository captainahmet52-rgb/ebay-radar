// Partner Telegram bildirimleri. Hata asla fırlatmaz; müşteri e-posta/telefonu ASLA mesajda olmaz.
import { notifyUserTelegram } from "@/lib/telegram";

export type NotifyKey = "newCustomer" | "commission" | "payout" | "reminder" | "coach";

/** Tercih kaydı yoksa ya da anahtar false değilse bildirim açık sayılır. */
export function isNotifyEnabled(prefs: unknown, key: NotifyKey): boolean {
  if (!prefs || typeof prefs !== "object" || Array.isArray(prefs)) return true;
  return (prefs as Record<string, unknown>)[key] !== false;
}

export async function notifyPartner(partnerId: string, prefs: unknown, key: NotifyKey, text: string): Promise<void> {
  if (!isNotifyEnabled(prefs, key)) return;
  try {
    await notifyUserTelegram(partnerId, text);
  } catch (err) {
    console.error("[partner notify]", key, err instanceof Error ? err.message : "hata");
  }
}
