// Kaptan Paneli gün hesapları. Gün = Europe/Istanbul "YYYY-MM-DD" (saf fonksiyonlar, DB yok).

const TZ = "Europe/Istanbul";
const DAY_MS = 86_400_000;

const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
const timeFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hourCycle: "h23", hour: "2-digit", minute: "2-digit" });

export const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Verilen anın İstanbul takvim günü: "2026-12-13". */
export function istanbulDay(d: Date = new Date()): string {
  return dayFmt.format(d);
}

/** İstanbul saati (0-23). */
export function istanbulHour(d: Date = new Date()): number {
  const part = timeFmt.formatToParts(d).find((p) => p.type === "hour");
  return Number(part?.value ?? 0) % 24;
}

/** "YYYY-MM-DD" + n gün (takvim aritmetiği, saat dilimi bağımsız). */
export function addDays(day: string, n: number): string {
  const t = Date.parse(`${day}T00:00:00Z`);
  return new Date(t + n * DAY_MS).toISOString().slice(0, 10);
}

/** 0 = Pazartesi … 6 = Pazar */
export function weekdayIndex(day: string): number {
  const js = new Date(`${day}T00:00:00Z`).getUTCDay(); // 0 = Pazar
  return (js + 6) % 7;
}

/** O günün haftasının Pazartesi'si. */
export function mondayOf(day: string): string {
  return addDays(day, -weekdayIndex(day));
}

/** Pazartesi → Pazar 7 gün. which = "this" (içinde bulunulan hafta) | "last" (geçen hafta). */
export function weekDays(today: string, which: "this" | "last"): string[] {
  const start = which === "last" ? addDays(mondayOf(today), -7) : mondayOf(today);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

export const WEEKDAY_TR = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"] as const;

/** İstanbul gün başlangıcı (00:00, UTC+3 sabit) — DB aralıkları için. */
export function istanbulDayStart(day: string): Date {
  return new Date(`${day}T00:00:00+03:00`);
}

/** Saate göre selamlama (İstanbul saati). */
export function greetingFor(hour: number): string {
  if (hour >= 5 && hour < 12) return "İyi sabahlar";
  if (hour >= 12 && hour < 18) return "İyi günler";
  if (hour >= 18 && hour < 22) return "İyi akşamlar";
  return "İyi geceler";
}

export type WhatsappPhase = "before" | "now" | "done";

export const WHATSAPP_START_HOUR = 17;
export const WHATSAPP_END_HOUR = 18;

/** Akşam WhatsApp: 17:00 öncesi "başlıyor", 17-18 arası "şimdi", sonrası "bitti". */
export function whatsappPhase(hour: number): WhatsappPhase {
  if (hour < WHATSAPP_START_HOUR) return "before";
  if (hour < WHATSAPP_END_HOUR) return "now";
  return "done";
}

export type TelegramSlot = "morning" | "evening";

/**
 * Telegram zamanlaması (iş 10 dakikada bir koşar → tam dakikaya bağlı kalınmaz, saat penceresi):
 * 09:00-11:59 sabah özeti, 19:00-21:59 akşam kontrolü. Günde bir kez gönderme çağıranın işi.
 */
export function telegramSlotFor(hour: number): TelegramSlot | null {
  if (hour >= 9 && hour < 12) return "morning";
  if (hour >= 19 && hour < 22) return "evening";
  return null;
}

/** Bir tarihten sonra geçen tam saat (negatif olmaz). */
export function hoursSince(from: Date, now: Date): number {
  return Math.max(0, Math.floor((now.getTime() - from.getTime()) / 3_600_000));
}

/** E-posta yerel kısmından görünen ad: "ahmet.kadir42@x.com" → "Ahmet". */
export function firstNameFromEmail(email: string | null | undefined): string {
  const local = (email ?? "").split("@")[0] ?? "";
  const word = local.split(/[^A-Za-zÇĞİÖŞÜçğıöşü]+/).find(Boolean) ?? "";
  if (!word) return "Kaptan";
  return word.charAt(0).toLocaleUpperCase("tr-TR") + word.slice(1).toLocaleLowerCase("tr-TR");
}
