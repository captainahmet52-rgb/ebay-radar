// Kaptan Paneli → Bugün → Günün raporu. Gün = Europe/Istanbul "YYYY-MM-DD".
// Doğrulama (zod) + hafta tablosu (saf) + kayıt/gönderme (DB). Rapor metinleri Telegram'a taşınmaz
// (içinde telefon/isim olabilir); sahibe yalnız sayılar gider.
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { notifyOwner } from "@/lib/ops/notify";
import { firstNameFromEmail, istanbulDay, weekDays, WEEKDAY_TR } from "./day";

const MAX_INT = 10_000;
const MAX_TEXT = 2000;

const count = z.number().int().min(0).max(MAX_INT);
const text = z.string().max(MAX_TEXT).nullable();

/** Otomatik kayıt / gönderme gövdesi: her alan isteğe bağlı, bilinmeyen alan reddedilir. */
export const reportPatchSchema = z
  .object({
    callsTalked: count,
    salesCount: count,
    callNotes: text,
    whatsappMinutes: z.union([z.literal(0), z.literal(30), z.literal(60)]),
    whatsappReplied: count,
    opsNote: text,
    percentDone: z.number().int().min(0).max(100),
    completed: z.boolean(),
  })
  .partial()
  .strict();

export type ReportPatch = z.infer<typeof reportPatchSchema>;

export interface ReportView {
  day: string;
  callsTalked: number;
  salesCount: number;
  callNotes: string;
  whatsappMinutes: 0 | 30 | 60;
  whatsappReplied: number;
  opsNote: string;
  percentDone: number;
  completed: boolean;
  submittedAt: string | null;
}

export function emptyReport(day: string): ReportView {
  return {
    day,
    callsTalked: 0,
    salesCount: 0,
    callNotes: "",
    whatsappMinutes: 0,
    whatsappReplied: 0,
    opsNote: "",
    percentDone: 0,
    completed: false,
    submittedAt: null,
  };
}

type ReportRow = {
  day: string;
  callsTalked: number;
  salesCount: number;
  callNotes: string | null;
  whatsappMinutes: number;
  whatsappReplied: number;
  opsNote: string | null;
  percentDone: number;
  completed: boolean;
  submittedAt: Date | null;
};

const REPORT_SELECT = {
  day: true,
  callsTalked: true,
  salesCount: true,
  callNotes: true,
  whatsappMinutes: true,
  whatsappReplied: true,
  opsNote: true,
  percentDone: true,
  completed: true,
  submittedAt: true,
} as const;

function minutes(v: number): 0 | 30 | 60 {
  return v === 30 || v === 60 ? v : 0;
}

export function toReportView(r: ReportRow): ReportView {
  return {
    day: r.day,
    callsTalked: r.callsTalked,
    salesCount: r.salesCount,
    callNotes: r.callNotes ?? "",
    whatsappMinutes: minutes(r.whatsappMinutes),
    whatsappReplied: r.whatsappReplied,
    opsNote: r.opsNote ?? "",
    percentDone: r.percentDone,
    completed: r.completed,
    submittedAt: r.submittedAt ? r.submittedAt.toISOString() : null,
  };
}

/** Boş metin → null (DB'de "yazılmadı"). */
function cleanPatch(patch: ReportPatch) {
  const data: Record<string, unknown> = { ...patch };
  for (const k of ["callNotes", "opsNote"] as const) {
    if (k in data) data[k] = typeof data[k] === "string" && (data[k] as string).trim() ? (data[k] as string).trim() : null;
  }
  return data;
}

export async function getReport(userId: string, day: string): Promise<ReportView> {
  const row = await prisma.kaptanDailyReport.findUnique({ where: { userId_day: { userId, day } }, select: REPORT_SELECT });
  return row ? toReportView(row) : emptyReport(day);
}

/** Otomatik kayıt: yalnız gelen alanlar yazılır. */
export async function saveReport(userId: string, day: string, patch: ReportPatch): Promise<ReportView> {
  const data = cleanPatch(patch);
  const row = await prisma.kaptanDailyReport.upsert({
    where: { userId_day: { userId, day } },
    create: { userId, day, ...data },
    update: data,
    select: REPORT_SELECT,
  });
  return toReportView(row);
}

export function summaryText(firstName: string, day: string, r: ReportView): string {
  const wa = r.whatsappMinutes === 0 ? "WhatsApp'a bakmadı" : `WhatsApp ${r.whatsappMinutes} dk, ${r.whatsappReplied} kişiye cevap`;
  return (
    `Kaptan ${firstName} günün raporunu gönderdi (${day}).\n` +
    `Aramalar: ${r.callsTalked} kişiyle konuştu, ${r.salesCount} satış.\n` +
    `${wa}.\n` +
    `Günün %${r.percentDone}'i tamam${r.completed ? " · görevlerini tamamladı" : " · görevlerini tamamlamadı"}.`
  );
}

/** Raporu gönder: submittedAt yazılır, sahibe kısa özet gider. */
export async function submitReport(userId: string, day: string, patch: ReportPatch, now: Date = new Date()): Promise<ReportView> {
  const data = cleanPatch(patch);
  const row = await prisma.kaptanDailyReport.upsert({
    where: { userId_day: { userId, day } },
    create: { userId, day, ...data, submittedAt: now },
    update: { ...data, submittedAt: now },
    select: REPORT_SELECT,
  });
  const view = toReportView(row);
  try {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
    await notifyOwner("summary", summaryText(firstNameFromEmail(user?.email), day, view));
  } catch (err) {
    // Bildirim gitmese de rapor kaydedildi
    console.error("[kaptan/report] sahip bildirimi gönderilemedi:", err instanceof Error ? err.message : err);
  }
  return view;
}

export interface WeekRow {
  day: string;
  weekday: string;
  written: boolean;
  isFuture: boolean;
  callsTalked: number;
  salesCount: number;
  whatsappReplied: number;
  whatsappMinutes: number;
  note: string;
}

export interface WeekView {
  which: "this" | "last";
  rows: WeekRow[];
  totals: { daysWritten: number; callsTalked: number; salesCount: number; whatsappDays: number; whatsappReplied: number };
  /** Haftalık satış hedefi (Satış modülünden; yoksa null) */
  salesTarget: number | null;
}

type WeekInput = Pick<ReportRow, "day" | "callsTalked" | "salesCount" | "whatsappMinutes" | "whatsappReplied" | "callNotes" | "opsNote" | "submittedAt">;

/**
 * Pazartesi-Pazar satırları. "Yazıldı" = rapor gönderilmiş (submittedAt).
 * Gönderilmemiş taslağın sayıları da tabloda görünür ama gün "yazılmadı" sayılır.
 */
export function buildWeek(which: "this" | "last", today: string, rows: WeekInput[], salesTarget: number | null = null): WeekView {
  const byDay = new Map(rows.map((r) => [r.day, r]));
  const out: WeekRow[] = weekDays(today, which).map((day, i) => {
    const r = byDay.get(day);
    const note = (r?.callNotes?.trim() || r?.opsNote?.trim() || "").slice(0, 140);
    return {
      day,
      weekday: WEEKDAY_TR[i],
      written: Boolean(r?.submittedAt),
      isFuture: day > today,
      callsTalked: r?.callsTalked ?? 0,
      salesCount: r?.salesCount ?? 0,
      whatsappReplied: r?.whatsappReplied ?? 0,
      whatsappMinutes: r?.whatsappMinutes ?? 0,
      note,
    };
  });
  return {
    which,
    rows: out,
    totals: {
      daysWritten: out.filter((r) => r.written).length,
      callsTalked: out.reduce((s, r) => s + r.callsTalked, 0),
      salesCount: out.reduce((s, r) => s + r.salesCount, 0),
      whatsappDays: out.filter((r) => r.whatsappMinutes > 0).length,
      whatsappReplied: out.reduce((s, r) => s + r.whatsappReplied, 0),
    },
    salesTarget,
  };
}

export async function getWeek(userId: string, which: "this" | "last", now: Date = new Date(), salesTarget: number | null = null): Promise<WeekView> {
  const today = istanbulDay(now);
  const days = weekDays(today, which);
  const rows = await prisma.kaptanDailyReport.findMany({
    where: { userId, day: { gte: days[0], lte: days[6] } },
    take: 7,
    select: REPORT_SELECT,
  });
  return buildWeek(which, today, rows, salesTarget);
}

/** Bu kullanıcının bugünkü raporu gönderilmiş mi? (akşam Telegram hatırlatması) */
export async function submittedUserIds(day: string, userIds: string[]): Promise<Set<string>> {
  if (userIds.length === 0) return new Set();
  const rows = await prisma.kaptanDailyReport.findMany({
    where: { day, userId: { in: userIds }, submittedAt: { not: null } },
    take: userIds.length,
    select: { userId: true },
  });
  return new Set(rows.map((r) => r.userId));
}
