// Satış havuzu — SAF kurallar (veritabanı yok, test edilir).
// Telefon/e-posta kişisel veridir: havuzda maskelenir, loglanmaz, yapay zekaya gitmez.

import { z } from "zod";

// ─── Sabitler ──────────────────────────────────────────────────────────────
export const DAILY_CALL_TARGET = 3;
export const WEEK_SALES_TARGET = 1;
/** Bir Kaptan'ın aynı anda elinde tutabileceği numara sayısı */
export const MAX_OPEN_LEADS = 3;
/** Bu turdan sonra "açmadı" gelirse numara kaybedilir (lost) */
export const MAX_ROUND = 3;
export const APPOINTMENT_MAX_DAYS = 60;
/** Havuzda "yeni" sayılma süresi */
export const POOL_NEW_DAYS = 7;
/** Üstlenip hiç aramayan numara bu süre sonra havuza döner */
export const STALE_CLAIM_HOURS = 48;
export const PHONE_MIN_DIGITS = 10;
export const PHONE_MAX_DIGITS = 15;

const DAY_MS = 24 * 3600_000;
/** Türkiye 2016'dan beri sabit UTC+3 (yaz saati yok). */
const ISTANBUL_OFFSET_MS = 3 * 3600_000;

export const LEAD_SOURCES = ["signup", "manual", "whatsapp", "support", "other"] as const;
export const LEAD_MARKETS = ["ebay", "etsy", "amazon", "shopify", "general"] as const;
export const OUTCOMES = ["no_answer", "appointment", "sold", "not_interested", "call_back", "wrong_number"] as const;
export type LeadSource = (typeof LEAD_SOURCES)[number];
export type LeadMarket = (typeof LEAD_MARKETS)[number];
export type Outcome = (typeof OUTCOMES)[number];
export type LeadStatus = "pool" | "claimed" | "appointment" | "sold" | "lost";

export const OUTCOME_LABEL: Record<Outcome, string> = {
  no_answer: "Açmadı",
  appointment: "Randevu",
  sold: "Satış oldu",
  not_interested: "İlgilenmiyor",
  call_back: "Sonra ara",
  wrong_number: "Yanlış numara",
};
export const MARKET_LABEL: Record<LeadMarket, string> = {
  ebay: "eBay",
  etsy: "Etsy",
  amazon: "Amazon",
  shopify: "Shopify",
  general: "Genel",
};

// ─── Telefon / e-posta ─────────────────────────────────────────────────────
/**
 * Yalnız rakam; 00 ile başlıyorsa uluslararası öneki atar. 10–15 hane değilse null.
 * Türkiye cep numarası kısa yazıldıysa (0555… ya da 555…) 90 öneki eklenir ki wa.me / dedupe tutarlı olsun.
 */
export function normalizePhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let digits = raw.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  else if (/^05\d{9}$/.test(digits)) digits = `90${digits.slice(1)}`;
  else if (/^5\d{9}$/.test(digits)) digits = `90${digits}`;
  if (digits.length < PHONE_MIN_DIGITS || digits.length > PHONE_MAX_DIGITS) return null;
  return digits;
}

/** "905551234567" → "9055 *** ** 67" (ilk 4 + son 2 hane). */
export function maskPhone(phone: string | null | undefined): string | null {
  const digits = normalizePhone(phone);
  if (!digits) return null;
  return `${digits.slice(0, 4)} *** ** ${digits.slice(-2)}`;
}

/** "ali@gmail.com" → "a***@g***.com" */
export function maskEmail(email: string | null | undefined): string | null {
  if (!email) return null;
  const at = email.lastIndexOf("@");
  if (at < 1) return "***";
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  const dot = domain.lastIndexOf(".");
  const host = dot > 0 ? domain.slice(0, dot) : domain;
  const tld = dot > 0 ? domain.slice(dot) : "";
  return `${local.charAt(0)}***@${host.charAt(0)}***${tld}`;
}

// ─── Gün / hafta (Europe/Istanbul) ─────────────────────────────────────────
/** İstanbul gününün başlangıcı (UTC anı). */
export function istanbulDayStart(now: Date): Date {
  const local = now.getTime() + ISTANBUL_OFFSET_MS;
  return new Date(Math.floor(local / DAY_MS) * DAY_MS - ISTANBUL_OFFSET_MS);
}

/** İstanbul haftasının (Pazartesi 00:00) başlangıcı (UTC anı). */
export function istanbulWeekStart(now: Date): Date {
  const dayStart = istanbulDayStart(now);
  const localDay = new Date(dayStart.getTime() + ISTANBUL_OFFSET_MS).getUTCDay(); // 0=Pazar
  const sinceMonday = (localDay + 6) % 7;
  return new Date(dayStart.getTime() - sinceMonday * DAY_MS);
}

/** "YYYY-MM-DD" (İstanbul) */
export function istanbulDayKey(now: Date): string {
  return new Date(now.getTime() + ISTANBUL_OFFSET_MS).toISOString().slice(0, 10);
}

// ─── Kaynak metni ──────────────────────────────────────────────────────────
export function sourceText(source: string): string {
  switch (source) {
    case "signup":
      return "Siteye kayıt oldu, paketi yok";
    case "manual":
      return "Elle eklendi";
    case "whatsapp":
      return "WhatsApp'tan geldi";
    case "support":
      return "Canlı destekten geldi";
    default:
      return "Diğer kaynak";
  }
}

// ─── Üstlenme sınırı ───────────────────────────────────────────────────────
export function canClaimMore(openCount: number): boolean {
  return openCount < MAX_OPEN_LEADS;
}

// ─── Sonuç kuralları ───────────────────────────────────────────────────────
export interface LeadState {
  status: LeadStatus;
  round: number;
}

export interface LeadPatch {
  status: LeadStatus;
  round: number;
  /** true → claimedById/claimedAt temizlenir (havuza döner) */
  releaseClaim: boolean;
  /** null → randevu alanı temizlenir */
  appointmentAt: Date | null;
  /** her zaman sıfırlanır: yeni randevu yeniden hatırlatılsın */
  remindedAt: null;
}

export type OutcomeResult =
  | { ok: true; patch: LeadPatch; notifySale: boolean }
  | { ok: false; error: string };

export interface OutcomeInput {
  outcome: Outcome;
  appointmentAt?: Date | null;
}

export function validateAppointment(at: Date | null | undefined, now: Date): string | null {
  if (!at || Number.isNaN(at.getTime())) return "Randevu için tarih ve saat seç";
  if (at.getTime() <= now.getTime()) return "Randevu tarihi gelecekte olmalı";
  if (at.getTime() > now.getTime() + APPOINTMENT_MAX_DAYS * DAY_MS) return `Randevu en fazla ${APPOINTMENT_MAX_DAYS} gün sonrasına verilebilir`;
  return null;
}

/** Görüşme sonucunun numarayı nereye götürdüğünü hesaplar. */
export function applyOutcome(lead: LeadState, input: OutcomeInput, now: Date): OutcomeResult {
  if (lead.status !== "claimed" && lead.status !== "appointment") {
    return { ok: false, error: "Bu numara şu an sende değil" };
  }
  const keep = { remindedAt: null, appointmentAt: null } as const;
  switch (input.outcome) {
    case "no_answer": {
      // Tur 3'te de açmadıysa numara kaybedilir; yoksa bir sonraki turla havuza döner
      if (lead.round >= MAX_ROUND) {
        return { ok: true, notifySale: false, patch: { status: "lost", round: lead.round, releaseClaim: false, ...keep } };
      }
      return { ok: true, notifySale: false, patch: { status: "pool", round: lead.round + 1, releaseClaim: true, ...keep } };
    }
    case "call_back":
      return { ok: true, notifySale: false, patch: { status: "claimed", round: lead.round, releaseClaim: false, ...keep } };
    case "appointment": {
      const err = validateAppointment(input.appointmentAt, now);
      if (err) return { ok: false, error: err };
      return {
        ok: true,
        notifySale: false,
        patch: { status: "appointment", round: lead.round, releaseClaim: false, appointmentAt: input.appointmentAt as Date, remindedAt: null },
      };
    }
    case "sold":
      return { ok: true, notifySale: true, patch: { status: "sold", round: lead.round, releaseClaim: false, ...keep } };
    case "not_interested":
    case "wrong_number":
      return { ok: true, notifySale: false, patch: { status: "lost", round: lead.round, releaseClaim: false, ...keep } };
  }
}

/** Telegram'a giden satış mesajı — telefon/e-posta YOK. */
export function saleMessage(operatorEmail: string, market: string): string {
  const label = MARKET_LABEL[market as LeadMarket] ?? market;
  return `💰 Satış: ${operatorEmail} bir satış kapattı (${label})`;
}

// ─── Girdi şemaları (zod) ──────────────────────────────────────────────────
const noteField = z.string().trim().max(500, "Not en fazla 500 karakter").optional();

export const outcomeSchema = z.object({
  outcome: z.enum(OUTCOMES),
  note: noteField,
  /** ISO tarih-saat */
  appointmentAt: z.string().datetime({ offset: true }).optional(),
});

const phoneField = z
  .string()
  .trim()
  .max(40)
  .transform((v, ctx) => {
    const n = normalizePhone(v);
    if (!n) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Telefon 10-15 haneli olmalı (ülke koduyla)" });
      return z.NEVER;
    }
    return n;
  });

export const createLeadSchema = z.object({
  name: z.string().trim().min(1, "İsim yaz").max(120),
  phone: phoneField,
  email: z.string().trim().toLowerCase().email("E-posta biçimi geçersiz").max(200).optional().or(z.literal("").transform(() => undefined)),
  market: z.enum(LEAD_MARKETS).default("general"),
  note: noteField,
});

export const setPhoneSchema = z.object({ phone: phoneField });

export const marketFilterSchema = z.enum(["all", ...LEAD_MARKETS]).default("all");
