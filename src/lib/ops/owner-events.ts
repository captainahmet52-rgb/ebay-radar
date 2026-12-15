// İş olayları — YALNIZ SAHİBE (ekip botu → ownerChatIds). Kaptan'a / partnere ASLA gitmez.
// Yeni satış mesajı sahibin isteğiyle müşterinin telefon + e-postasını İÇERİR (sahip-özel kanal,
// "PII yok" kuralının tek istisnası). Düz metin; alanlar tek satıra indirilip kısaltılır.
import { notifyOwner } from "@/lib/ops/notify";

const FIELD_MAX = 80;

function field(v: string | null | undefined): string {
  const s = (v ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  return s ? s.slice(0, FIELD_MAX) : "-";
}

export interface SaleEvent {
  name: string | null;
  phone: string | null;
  email: string | null;
  marketLabel: string;
  sellerEmail: string | null;
  soldToday: number;
}

export function saleOwnerText(e: SaleEvent): string {
  return [
    `💰 Yeni satış! ${field(e.name)}`,
    `📞 ${field(e.phone)}`,
    `✉️ ${field(e.email)}`,
    `pazar: ${field(e.marketLabel)}`,
    `satan: ${field(e.sellerEmail)}`,
    `bugün toplam: ${e.soldToday}`,
  ].join(" · ");
}

export async function notifyOwnerSale(e: SaleEvent): Promise<void> {
  await notifyOwner("event", saleOwnerText(e));
}

export function balanceChangeText(userEmail: string, amountUsd: number, balanceUsd: number): string {
  const abs = Math.abs(amountUsd).toFixed(2);
  const bal = balanceUsd.toFixed(2);
  return amountUsd < 0
    ? `➖ Bakiye düşüldü: ${field(userEmail)} · -$${abs} · yeni bakiye $${bal}`
    : `💳 Bakiye yüklendi: ${field(userEmail)} · +$${abs} · yeni bakiye $${bal}`;
}

export async function notifyOwnerBalanceChange(userEmail: string, amountUsd: number, balanceUsd: number): Promise<void> {
  await notifyOwner("event", balanceChangeText(userEmail, amountUsd, balanceUsd));
}
