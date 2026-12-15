// Operasyon bildirimleri (Telegram):
//   - SAHİP (ADMIN_EMAIL listesindeki hesaplar + TELEGRAM_OWNER_CHAT_ID): 🔴 acil, 🟡 bilgi, 📊 akşam özeti
//   - KAPTAN (role = operator): yalnız sipariş + eklenti işleri (para/müşteri bilgisi YOK)
// Aynı uyarı kısa sürede tekrar gelmesin diye "dedupeKey" ile susturulur (OpsSetting'de tutulur).

import { prisma } from "@/lib/prisma";
import { isTelegramConfigured, sendTelegram } from "@/lib/telegram";
import { getOps, setOps } from "@/lib/ops/settings";

// "event": iş olayı (yeni satış, bakiye hareketi) — kendi emoji'siyle başlar, ek başlık yok.
export type OwnerLevel = "urgent" | "info" | "summary" | "event";
const PREFIX: Record<OwnerLevel, string> = { urgent: "🔴 ACİL", info: "🟡 Bilgi", summary: "📊 Günün özeti", event: "" };

function adminEmails(): string[] {
  return (process.env.ADMIN_EMAIL ?? "").split(",").map((e) => e.trim()).filter(Boolean);
}

async function ownerChatIds(): Promise<string[]> {
  const ids = new Set<string>();
  const envId = process.env.TELEGRAM_OWNER_CHAT_ID?.trim();
  if (envId) ids.add(envId);
  const emails = adminEmails();
  if (emails.length) {
    const rows = await prisma.user.findMany({
      where: { email: { in: emails }, telegramChatId: { not: null } },
      select: { telegramChatId: true },
    });
    for (const r of rows) if (r.telegramChatId) ids.add(r.telegramChatId);
  }
  return [...ids];
}

async function operatorChatIds(): Promise<string[]> {
  const rows = await prisma.user.findMany({
    where: { role: "operator", telegramChatId: { not: null } },
    select: { telegramChatId: true },
    take: 20,
  });
  return rows.map((r) => r.telegramChatId).filter((v): v is string => Boolean(v));
}

/** dedupeKey verilmişse aynı anahtar `windowMs` içinde ikinci kez gönderilmez. */
async function shouldSend(dedupeKey: string | undefined, windowMs: number): Promise<boolean> {
  if (!dedupeKey) return true;
  const key = `alert.${dedupeKey}`;
  const last = await getOps<{ at?: string }>(key, {});
  if (last.at && Date.now() - new Date(last.at).getTime() < windowMs) return false;
  await setOps(key, { at: new Date().toISOString() });
  return true;
}

export interface NotifyOptions {
  dedupeKey?: string;
  /** Varsayılan 6 saat */
  dedupeMs?: number;
}

export async function notifyOwner(level: OwnerLevel, text: string, opts: NotifyOptions = {}): Promise<void> {
  if (!isTelegramConfigured("ops")) return;
  try {
    if (!(await shouldSend(opts.dedupeKey, opts.dedupeMs ?? 6 * 3600_000))) return;
    const ids = await ownerChatIds();
    const body = PREFIX[level] ? `${PREFIX[level]}\n${text}` : text;
    await Promise.all(ids.map((id) => sendTelegram(id, body, "ops")));
  } catch (err) {
    console.warn("[ops-notify] sahip bildirimi gönderilemedi:", err instanceof Error ? err.message : "hata");
  }
}

export async function notifyOperators(text: string, opts: NotifyOptions = {}): Promise<void> {
  if (!isTelegramConfigured("ops")) return;
  try {
    if (!(await shouldSend(opts.dedupeKey ? `op.${opts.dedupeKey}` : undefined, opts.dedupeMs ?? 6 * 3600_000))) return;
    const ids = await operatorChatIds();
    await Promise.all(ids.map((id) => sendTelegram(id, `⚓ Kaptan\n${text}`, "ops")));
  } catch (err) {
    console.warn("[ops-notify] kaptan bildirimi gönderilemedi:", err instanceof Error ? err.message : "hata");
  }
}

/** Siparişle ilgili, hem sahibe (acil) hem Kaptan'a giden iş. Kaptan metni para içermez. */
export async function notifyOrderProblem(ownerText: string, operatorText: string, opts: NotifyOptions = {}): Promise<void> {
  await Promise.all([notifyOwner("urgent", ownerText, opts), notifyOperators(operatorText, opts)]);
}
