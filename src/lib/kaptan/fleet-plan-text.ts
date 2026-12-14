// Filo planı kartının düz Türkçe metinleri (saf — DB yok, test edilir). Rakamlar canlı veriden gelir.
// "**kalın**" işaretli kısım arayüzde kalın yazılır.

export interface RoleTextInput {
  current: number;
  /** Stok / ürün verisi için hesaplanan gereken sayı; ASIN için plan sayısı. */
  target: number;
  perAgentDaily: number;
}

export const fmtTr = (n: number): string => Math.round(n).toLocaleString("tr-TR");
const fmtDay = (d: number): string => d.toLocaleString("tr-TR", { maximumFractionDigits: 1 });

/** Rozet metni: "24 / 18 açık ✓", "1 / 3 açık · 2 eksik", ASIN için "1 / 20 plan · 19 eksik". */
export function pillText(role: "stock" | "product" | "asin", current: number, target: number): { text: string; ok: boolean } {
  const ok = current >= target;
  const unit = role === "asin" ? "plan" : "açık";
  return { text: `${current} / ${target} ${unit}${ok ? " ✓" : ` · ${target - current} eksik`}`, ok };
}

/** Doluluk çubuğu: min(çalışan / gereken, 1). Gereken 0 ise dolu. */
export function progressOf(current: number, target: number): number {
  if (target <= 0) return 1;
  return Math.max(0, Math.min(1, current / target));
}

/** Üstteki açıklama kutusu: stok kontrolün gerçek hesabı. */
export function stockIntro(i: RoleTextInput & { listings: number }): string {
  const speed = fmtTr(i.perAgentDaily);
  if (i.listings <= 0) return `Şu an takipte yayında ürün yok; stok kontrol eklentisine şimdilik gerek yok (${i.current} çalışıyor).`;
  const verdict = i.current >= i.target ? "yeterli." : `${i.target - i.current} eklenti eksik.`;
  return `Bir stok kontrol eklentisi günde ~${speed} ürüne bakıyor. ${fmtTr(i.listings)} ürünün her birine her gün bakmak için ${fmtTr(i.listings)} ÷ ${speed} ≈ **${i.target} eklenti** gerekiyor; şu an ${i.current} çalışıyor — ${verdict}`;
}

export function stockDescription(i: RoleTextInput & { listings: number; plan: number }): string {
  const planNote = i.target > i.plan ? ` Plandaki ${i.plan} eklenti yetmez.` : "";
  return `Yayındaki ${fmtTr(i.listings)} ilanın Amazon stok/fiyatına bakar. Her ilana günde bir bakış için ${i.target} eklenti gerekir. Bir eklenti günde ~${fmtTr(i.perAgentDaily)} ürün.${planNote}`;
}

export function productDescription(
  i: RoleTextInput & { demand: number; backlog: number; intakePerDay: number | null; plannedAsin: number; marginPct: number }
): string {
  const intake = i.intakePerDay !== null && i.intakePerDay > 0 ? ` Son 7 günde depoya günde ~${fmtTr(i.intakePerDay)} ürün girdi.` : "";
  return (
    `Depoya girecek aday ürünlerin Amazon sayfasını okur.${intake} Kuyrukta ${fmtTr(i.backlog)} aday bekliyor. ` +
    `${i.plannedAsin} ASIN toplayıcının açacağı iş dahil günde ~${fmtTr(i.demand)} ürün sayfası işi var; %${i.marginPct} pay ile ${i.target} eklenti gerekir. ` +
    `Bir eklenti günde ~${fmtTr(i.perAgentDaily)} ürün.`
  );
}

export function asinDescription(i: RoleTextInput & { backlog: number; clearDays: number | null; queueOk: boolean; extraNeeded: number }): string {
  const cap = fmtTr(i.target * i.perAgentDaily);
  const queue =
    i.backlog <= 0
      ? "Kuyrukta bekleyen kelime yok."
      : i.queueOk
        ? `Kuyrukta ${fmtTr(i.backlog)} kelime var; bu planla ~${fmtDay(i.clearDays ?? 0)} günde biter.`
        : `Kuyrukta ${fmtTr(i.backlog)} kelime var; bu planla ${i.clearDays === null ? "bitmez" : `~${fmtDay(i.clearDays)} günde biter`} — ${i.extraNeeded} tane daha gerekir.`;
  return `Kelimeyle Amazon'da arayıp yeni ürün bulur. Plandaki ${i.target} eklenti günde ~${cap} kelime arar. ${queue} Bir eklenti günde ~${fmtTr(i.perAgentDaily)} kelime.`;
}
