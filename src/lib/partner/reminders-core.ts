// Partner hatırlatma kuralları — SAF (veritabanı yok, test edilir; tarayıcıda da kullanılabilir).
// Saat dilimi: Europe/Istanbul. Türkiye 2016'dan beri sabit UTC+3 kullanır (yaz saati yok),
// bu yüzden Intl yerine sabit +3 saat kayması kullanılır — hem hızlı hem deterministik.
//
// Saklama düzeni (şemada ayrı alan yok, PartnerReminder.weekdays Int[] yeniden kullanılır):
//   weekly   → [haftanın günü]           (0=Pazar … 6=Cumartesi)
//   weekdays → [seçili günler...]        (0=Pazar … 6)
//   monthly  → [ayın günü]               (1-31; kısa ayda ayın son gününe iner, sonraki ay yine asıl gün)
//   yearly   → [ay, gün]                 (1-12, 1-31; 29 Şubat → 28 Şubat'a iner)
//   diğerleri → []
// every_n_days için başlangıç günü = nextRunAt'in İstanbul günüdür (her tetiklemede n gün ilerler).

import { z } from "zod";

export const REPEATS = ["once", "daily", "weekly", "weekdays", "monthly", "yearly", "every_n_days"] as const;
export type Repeat = (typeof REPEATS)[number];

export const REPEAT_LABEL: Record<Repeat, string> = {
  once: "Tek seferlik",
  daily: "Her gün",
  weekly: "Her hafta",
  weekdays: "Belirli günler",
  monthly: "Her ay",
  yearly: "Her yıl",
  every_n_days: "Her X günde bir",
};

export const WEEKDAY_LABEL = ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"] as const;

export const MAX_TITLE = 120;
export const MAX_MESSAGE = 1000;
export const MAX_EVERY_N_DAYS = 365;
/** Bir sonraki tetiklemeyi ararken en fazla bu kadar gün ileri bakılır (yıllık + 29 Şubat dahil). */
const MAX_SCAN_DAYS = 800;

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const MINUTE_MS = 60_000;
const ISTANBUL_OFFSET_MS = 3 * HOUR_MS;

export const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
export const DAY_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface ReminderSchedule {
  repeat: string;
  weekdays: number[];
  everyNDays: number | null;
  timeHm: string;
  nextRunAt: Date;
}

// ─── İstanbul gün/saat yardımcıları ────────────────────────────────────────
/** Anın İstanbul takvim günü numarası (1970-01-01'den beri gün). */
export function istanbulDayIndex(d: Date): number {
  return Math.floor((d.getTime() + ISTANBUL_OFFSET_MS) / DAY_MS);
}

export function dayIndexToKey(idx: number): string {
  return new Date(idx * DAY_MS).toISOString().slice(0, 10);
}

/** "YYYY-MM-DD" geçerli bir takvim günüyse gün numarası, değilse null. */
export function dayKeyToIndex(key: string): number | null {
  if (!DAY_KEY_RE.test(key)) return null;
  const t = Date.parse(`${key}T00:00:00Z`);
  if (Number.isNaN(t)) return null;
  const idx = Math.floor(t / DAY_MS);
  return dayIndexToKey(idx) === key ? idx : null;
}

/** İstanbul'da "gün + HH:MM" anı (UTC Date). */
export function istanbulInstant(dayIdx: number, timeHm: string): Date {
  const m = TIME_RE.exec(timeHm);
  const hours = m ? Number(m[1]) : 0;
  const minutes = m ? Number(m[2]) : 0;
  return new Date(dayIdx * DAY_MS + hours * HOUR_MS + minutes * MINUTE_MS - ISTANBUL_OFFSET_MS);
}

export function istanbulDayKeyOf(d: Date): string {
  return dayIndexToKey(istanbulDayIndex(d));
}

/** Anın İstanbul saati "HH:MM". */
export function istanbulTimeHm(d: Date): string {
  return new Date(d.getTime() + ISTANBUL_OFFSET_MS).toISOString().slice(11, 16);
}

function dayInfo(idx: number): { year: number; month: number; day: number; dow: number } {
  const d = new Date(idx * DAY_MS);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), dow: d.getUTCDay() };
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

// ─── Eşleşme + sonraki tetikleme ───────────────────────────────────────────
function matchesDay(r: ReminderSchedule, idx: number, anchorIdx: number): boolean {
  const info = dayInfo(idx);
  const anchor = dayInfo(anchorIdx);
  switch (r.repeat) {
    case "once":
      return idx === anchorIdx;
    case "daily":
      return true;
    case "weekly":
      return info.dow === (r.weekdays[0] ?? anchor.dow);
    case "weekdays":
      return r.weekdays.includes(info.dow);
    case "monthly": {
      const wanted = r.weekdays[0] ?? anchor.day;
      return info.day === Math.min(wanted, daysInMonth(info.year, info.month));
    }
    case "yearly": {
      const month = r.weekdays.length >= 2 ? r.weekdays[0] : anchor.month;
      const wanted = r.weekdays.length >= 2 ? r.weekdays[1] : anchor.day;
      return info.month === month && info.day === Math.min(wanted, daysInMonth(info.year, info.month));
    }
    case "every_n_days": {
      const n = r.everyNDays ?? 0;
      if (n < 1) return false;
      const diff = idx - anchorIdx;
      return diff >= 0 && diff % n === 0;
    }
    default:
      return false;
  }
}

function scan(r: ReminderSchedule, after: Date, fromIdx: number, anchorIdx: number): Date | null {
  for (let idx = fromIdx; idx < fromIdx + MAX_SCAN_DAYS; idx++) {
    if (!matchesDay(r, idx, anchorIdx)) continue;
    const at = istanbulInstant(idx, r.timeHm);
    if (at.getTime() > after.getTime()) return at;
  }
  return null;
}

/**
 * Bir tetiklemeden SONRA bir sonraki tetikleme anı (`from`'dan kesin sonra).
 * Tek seferlik → null (bitti). Kaçırılan tetiklemeler toplu gönderilmez: bir sonraki uygun an bulunur.
 */
export function computeNextRunAt(r: ReminderSchedule, from: Date): Date | null {
  if (r.repeat === "once" || !TIME_RE.test(r.timeHm)) return null;
  const base = from.getTime() > r.nextRunAt.getTime() ? from : r.nextRunAt;
  return scan(r, base, istanbulDayIndex(base), istanbulDayIndex(r.nextRunAt));
}

/** Takvimde göstermek için: kayıt bu İstanbul gününde tetiklenir mi? (yalnız başlangıç gününden sonrası) */
export function occursOnDay(r: ReminderSchedule, dayKey: string): boolean {
  const idx = dayKeyToIndex(dayKey);
  if (idx === null) return false;
  const anchorIdx = istanbulDayIndex(r.nextRunAt);
  if (idx < anchorIdx) return false;
  return matchesDay(r, idx, anchorIdx);
}

// ─── Girdi şemaları ────────────────────────────────────────────────────────
const titleField = z.string().trim().min(1, "Başlık yaz").max(MAX_TITLE, `Başlık en fazla ${MAX_TITLE} karakter`);
const messageField = z.string().trim().max(MAX_MESSAGE, `Mesaj en fazla ${MAX_MESSAGE} karakter`);
const weekdaysField = z.array(z.number().int().min(0).max(6)).max(7);
const everyNField = z.number().int().min(1, "Gün sayısı en az 1").max(MAX_EVERY_N_DAYS, `Gün sayısı en fazla ${MAX_EVERY_N_DAYS}`);

const scheduleFields = {
  repeat: z.enum(REPEATS),
  weekdays: weekdaysField.optional(),
  everyNDays: everyNField.optional(),
  /** "YYYY-MM-DD" (İstanbul) + "HH:MM" — ya da tek bir an (runAt, ISO) */
  startDate: z.string().regex(DAY_KEY_RE, "Tarih geçersiz").optional(),
  timeHm: z.string().regex(TIME_RE, "Saat geçersiz (SS:DD)").optional(),
  runAt: z.string().datetime({ offset: true }).optional(),
};

export const reminderCreateSchema = z.object({
  title: titleField,
  message: messageField.optional(),
  leadId: z.string().min(1).max(60).optional(),
  ...scheduleFields,
});

export const reminderUpdateSchema = z.object({
  title: titleField.optional(),
  message: messageField.nullable().optional(),
  active: z.boolean().optional(),
  repeat: scheduleFields.repeat.optional(),
  weekdays: scheduleFields.weekdays,
  everyNDays: scheduleFields.everyNDays,
  startDate: scheduleFields.startDate,
  timeHm: scheduleFields.timeHm,
  runAt: scheduleFields.runAt,
});

export type ReminderCreateInput = z.infer<typeof reminderCreateSchema>;
export type ReminderUpdateInput = z.infer<typeof reminderUpdateSchema>;

export interface ScheduleInput {
  repeat: Repeat;
  weekdays?: number[];
  everyNDays?: number;
  startDate?: string;
  timeHm?: string;
  runAt?: string;
  /** İç kullanım: düzenlemede saklı ayın günü / yıllık gün korunur */
  storedWeekdays?: number[];
}

export interface BuiltSchedule {
  repeat: Repeat;
  weekdays: number[];
  everyNDays: number | null;
  timeHm: string;
  nextRunAt: Date;
}

export type ScheduleResult = { ok: true; value: BuiltSchedule } | { ok: false; error: string };

function resolveStart(input: ScheduleInput): { startIdx: number; timeHm: string } | string {
  if (input.runAt) {
    const at = new Date(input.runAt);
    if (Number.isNaN(at.getTime())) return "Tarih ve saat geçersiz";
    return { startIdx: istanbulDayIndex(at), timeHm: istanbulTimeHm(at) };
  }
  if (!input.startDate || !input.timeHm) return "Tarih ve saat seç";
  const startIdx = dayKeyToIndex(input.startDate);
  if (startIdx === null) return "Tarih geçersiz";
  if (!TIME_RE.test(input.timeHm)) return "Saat geçersiz (SS:DD)";
  return { startIdx, timeHm: input.timeHm };
}

function normalizeWeekdays(input: ScheduleInput, startIdx: number): number[] | string {
  const start = dayInfo(startIdx);
  switch (input.repeat) {
    case "weekly":
      return [start.dow];
    case "weekdays": {
      const days = [...new Set(input.weekdays ?? [])].sort((a, b) => a - b);
      return days.length > 0 ? days : "En az bir gün seç";
    }
    case "monthly":
      return input.storedWeekdays?.length === 1 ? input.storedWeekdays : [start.day];
    case "yearly":
      return input.storedWeekdays?.length === 2 ? input.storedWeekdays : [start.month, start.day];
    default:
      return [];
  }
}

/** Kullanıcı girdisinden saklanacak düzen + ilk tetikleme anı. Geçmişe tek seferlik kurulamaz. */
export function buildSchedule(input: ScheduleInput, now: Date): ScheduleResult {
  const start = resolveStart(input);
  if (typeof start === "string") return { ok: false, error: start };
  const weekdays = normalizeWeekdays(input, start.startIdx);
  if (typeof weekdays === "string") return { ok: false, error: weekdays };
  if (input.repeat === "every_n_days" && !input.everyNDays) return { ok: false, error: "Kaç günde bir olacağını yaz" };
  const everyNDays = input.repeat === "every_n_days" ? (input.everyNDays ?? null) : null;

  const candidate = istanbulInstant(start.startIdx, start.timeHm);
  let nextRunAt: Date | null;
  if (input.repeat === "once") {
    nextRunAt = candidate.getTime() > now.getTime() ? candidate : null;
  } else {
    const spec: ReminderSchedule = { repeat: input.repeat, weekdays, everyNDays, timeHm: start.timeHm, nextRunAt: candidate };
    nextRunAt = scan(spec, now, Math.max(start.startIdx, istanbulDayIndex(now)), start.startIdx);
  }
  if (!nextRunAt) return { ok: false, error: "Geçmiş bir zamana hatırlatma kurulamaz" };
  return { ok: true, value: { repeat: input.repeat, weekdays, everyNDays, timeHm: start.timeHm, nextRunAt } };
}

/** Telegram mesajı (düz metin): başlık + isteğe bağlı mesaj. Telefon/e-posta içermez. */
export function reminderText(title: string, message: string | null | undefined): string {
  const body = message?.trim();
  return body ? `⏰ ${title}\n${body}` : `⏰ ${title}`;
}

// ─── Okunur özet (arayüz) ──────────────────────────────────────────────────
const WEEKDAY_SHORT = ["Paz", "Pzt", "Sal", "Çar", "Per", "Cum", "Cmt"] as const;
const MONTH_NAME = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"] as const;

/** "Her hafta Çarşamba 10:00" gibi tek satırlık özet. */
export function describeRepeat(r: { repeat: string; weekdays: number[]; everyNDays: number | null; timeHm: string }): string {
  const t = r.timeHm;
  switch (r.repeat) {
    case "daily":
      return `Her gün ${t}`;
    case "weekly":
      return `Her hafta ${WEEKDAY_LABEL[r.weekdays[0] ?? 0]} ${t}`;
    case "weekdays":
      return `${r.weekdays.map((d) => WEEKDAY_SHORT[d]).join(", ")} ${t}`;
    case "monthly":
      return `Her ayın ${r.weekdays[0] ?? "?"}. günü ${t}`;
    case "yearly":
      return `Her yıl ${r.weekdays[1] ?? "?"} ${MONTH_NAME[(r.weekdays[0] ?? 1) - 1] ?? ""} ${t}`;
    case "every_n_days":
      return `${r.everyNDays ?? "?"} günde bir ${t}`;
    default:
      return `Tek seferlik ${t}`;
  }
}
