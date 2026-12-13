// Partner akşam koçu — SAF kurallar (veritabanı/AI yok, test edilir).
// Gizlilik: yalnız İSİM geçer. Telefon / e-posta ne metne ne yapay zekaya gider.

import { DAILY_CALL_TARGET, MAX_OPEN_LEADS, OUTCOME_LABEL, type Outcome } from "@/lib/kaptan/sales-core";

/** Koç raporu İstanbul saatiyle 20:00–21:59 arasında üretilir (iş 5 dakikada bir koşar). */
export const COACH_START_HOUR = 20;
export const COACH_END_HOUR = 22;
/** Üstlenip bu kadar saat hiç aranmayan numara "dürtülecek" sayılır. */
export const STALE_HOURS = 48;
export const MAX_COACH_CHARS = 1200;
const MAX_NAMES = 6;
const HOUR_MS = 3_600_000;
const ISTANBUL_OFFSET_MS = 3 * HOUR_MS;

export function isCoachWindow(istanbulHour: number): boolean {
  return istanbulHour >= COACH_START_HOUR && istanbulHour < COACH_END_HOUR;
}

export interface AppointmentItem {
  name: string;
  timeHm: string;
}

export interface DayStats {
  day: string;
  calls: number;
  outcomes: Record<string, number>;
  sold: number;
  appointmentsMade: number;
  openLeads: number;
  appointmentsToday: AppointmentItem[];
  appointmentsTomorrow: AppointmentItem[];
  /** Dürtülecekler — yalnız isimler */
  stale: string[];
}

export interface LeadForStats {
  name: string | null;
  status: string;
  claimedAt: Date | null;
  appointmentAt: Date | null;
  lastCallAt: Date | null;
}

/** İsim yerine telefon/e-posta yazılmış olabilir: rakam öbeği ya da @ varsa gösterme. */
export function safeName(name: string | null | undefined): string {
  const n = (name ?? "").trim().replace(/\s+/g, " ");
  if (!n || n.includes("@") || /\d{4,}/.test(n)) return "İsimsiz numara";
  return n.slice(0, 40);
}

function hmOf(d: Date): string {
  return new Date(d.getTime() + ISTANBUL_OFFSET_MS).toISOString().slice(11, 16);
}

function dayOfInstant(d: Date): string {
  return new Date(d.getTime() + ISTANBUL_OFFSET_MS).toISOString().slice(0, 10);
}

function addDayKey(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

export interface LeadSummary {
  openLeads: number;
  appointmentsToday: AppointmentItem[];
  appointmentsTomorrow: AppointmentItem[];
  stale: string[];
}

/** Elimdeki numaralardan: açık sayısı, bugün/yarın randevular, uzun süredir sessizler. */
export function summarizeLeads(leads: LeadForStats[], day: string, now: Date): LeadSummary {
  const tomorrow = addDayKey(day, 1);
  const todayAppts: AppointmentItem[] = [];
  const tomorrowAppts: AppointmentItem[] = [];
  const stale: string[] = [];

  for (const l of leads) {
    if (l.status === "appointment" && l.appointmentAt) {
      const key = dayOfInstant(l.appointmentAt);
      const item = { name: safeName(l.name), timeHm: hmOf(l.appointmentAt) };
      if (key === day) todayAppts.push(item);
      else if (key === tomorrow) tomorrowAppts.push(item);
      continue;
    }
    if (l.status !== "claimed") continue;
    const last = l.lastCallAt ?? l.claimedAt;
    if (last && now.getTime() - last.getTime() >= STALE_HOURS * HOUR_MS) stale.push(safeName(l.name));
  }
  const byTime = (a: AppointmentItem, b: AppointmentItem) => a.timeHm.localeCompare(b.timeHm);
  return {
    openLeads: leads.length,
    appointmentsToday: todayAppts.sort(byTime).slice(0, MAX_NAMES),
    appointmentsTomorrow: tomorrowAppts.sort(byTime).slice(0, MAX_NAMES),
    stale: stale.slice(0, MAX_NAMES),
  };
}

// ─── Metin ─────────────────────────────────────────────────────────────────
export function clampText(text: string, max: number = MAX_COACH_CHARS): string {
  const t = text.trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
}

function outcomeLine(stats: DayStats): string {
  const parts = Object.entries(stats.outcomes)
    .filter(([, n]) => n > 0)
    .map(([k, n]) => `${OUTCOME_LABEL[k as Outcome] ?? k} ${n}`);
  return parts.length ? ` (${parts.join(", ")})` : "";
}

function goodLines(stats: DayStats): string[] {
  const lines: string[] = [];
  if (stats.sold > 0) lines.push(`• ${stats.sold} satış kapattın, harika iş`);
  if (stats.appointmentsMade > 0) lines.push(`• ${stats.appointmentsMade} randevu aldın`);
  if (stats.calls >= DAILY_CALL_TARGET) lines.push(`• Günlük ${DAILY_CALL_TARGET} görüşme hedefini geçtin`);
  else if (stats.calls > 0) lines.push(`• ${stats.calls} kişiyle konuştun, ritmi bozma`);
  if (lines.length === 0) lines.push("• Bugün görüşme yok — yarın ilk aramayı sabaha bırakma");
  return lines;
}

function stepLines(stats: DayStats): string[] {
  const first = stats.appointmentsTomorrow.length
    ? `Yarınki randevulara hazırlan: ${stats.appointmentsTomorrow.map((a) => `${a.name} ${a.timeHm}`).join(", ")}`
    : stats.openLeads < MAX_OPEN_LEADS
      ? `Havuzdan yeni numara al (elinde ${stats.openLeads}/${MAX_OPEN_LEADS} var)`
      : "Elindeki numaraların hepsini sırayla ara";
  const second = stats.stale.length
    ? `Sessiz kalanlara bugün mesaj at ya da ara: ${stats.stale.join(", ")}`
    : "Konuştuğun herkesin sonucunu panele not düş";
  const third = `Yarın en az ${DAILY_CALL_TARGET} görüşme yap, her konuşmayı bir sonraki adımla bitir`;
  return [first, second, third].map((s, i) => `${i + 1}. ${s}`);
}

/** Yapay zeka yokken ya da hata olunca kullanılan düz şablon (aynı dört başlık). */
export function templateCoachText(stats: DayStats): string {
  const summary = `• Bugün ${stats.calls} görüşme${outcomeLine(stats)}, elinde ${stats.openLeads} numara var`;
  const stale = stats.stale.length ? stats.stale.map((n) => `• ${n} — ${STALE_HOURS / 24}+ gündür sessiz, dürt`).join("\n") : "• Dürtülecek kimse yok";
  return clampText(
    [
      "GÜNÜN ÖZETİ",
      summary,
      "",
      "İYİ GİDEN",
      ...goodLines(stats),
      "",
      "YARIN İÇİN 3 ADIM",
      ...stepLines(stats),
      "",
      "DÜRTÜLECEKLER",
      stale,
    ].join("\n")
  );
}

export const COACH_SYSTEM_PROMPT = [
  "Sen bir satış koçusun. Partner (satış yapan kişi) günü bitirdi; ona kısa Türkçe akşam raporu yaz.",
  "Samimi ama saygılı ve motive edici ol. En fazla 1000 karakter.",
  "Tam olarak şu dört başlığı kullan: GÜNÜN ÖZETİ, İYİ GİDEN, YARIN İÇİN 3 ADIM, DÜRTÜLECEKLER.",
  "YARIN İÇİN 3 ADIM numaralı olsun (1. 2. 3.). DÜRTÜLECEKLER'de yalnız verilen isimleri yaz.",
  "YALNIZ verilen verilere dayan; sayı ya da isim uydurma. Telefon, e-posta, para tutarı yazma.",
  "Markdown işareti (**, #) kullanma; düz metin yaz.",
].join("\n");

/** Modele giden kullanıcı metni: yalnız sayılar ve isimler. */
export function coachUserPrompt(stats: DayStats): string {
  return `Bugünün verileri (JSON):\n${JSON.stringify(stats)}`;
}
