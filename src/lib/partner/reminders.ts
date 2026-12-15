// Partner hatırlatmaları — veritabanı işlemleri. Kurallar reminders-core.ts'te (saf, testli).
// Gönderim yalnız Telegram'a düz metin; telefon/e-posta hiçbir yerde yer almaz.

import { prisma } from "@/lib/prisma";
import { sendTelegram } from "@/lib/telegram";
import { isPrefEnabled } from "@/lib/partner/notify-pref";
import {
  buildSchedule,
  computeNextRunAt,
  istanbulDayKeyOf,
  reminderText,
  type ReminderCreateInput,
  type ReminderUpdateInput,
  type Repeat,
  type ScheduleInput,
} from "@/lib/partner/reminders-core";

export { computeNextRunAt, buildSchedule, reminderText } from "@/lib/partner/reminders-core";

export class ReminderError extends Error {
  constructor(
    message: string,
    readonly status = 400
  ) {
    super(message);
  }
}

export const MAX_REMINDERS_PER_USER = 200;
const DUE_BATCH = 200;
const MAX_BATCHES = 5;

const SELECT = {
  id: true,
  userId: true,
  title: true,
  message: true,
  leadId: true,
  repeat: true,
  weekdays: true,
  everyNDays: true,
  timeHm: true,
  nextRunAt: true,
  lastSentAt: true,
  active: true,
  createdAt: true,
} as const;

interface ReminderRow {
  id: string;
  userId: string;
  title: string;
  message: string | null;
  leadId: string | null;
  repeat: string;
  weekdays: number[];
  everyNDays: number | null;
  timeHm: string;
  nextRunAt: Date;
  lastSentAt: Date | null;
  active: boolean;
  createdAt: Date;
}

export interface ReminderDto {
  id: string;
  title: string;
  message: string | null;
  leadId: string | null;
  repeat: string;
  weekdays: number[];
  everyNDays: number | null;
  timeHm: string;
  nextRunAt: string;
  lastSentAt: string | null;
  active: boolean;
  createdAt: string;
}

function toDto(r: ReminderRow): ReminderDto {
  return {
    id: r.id,
    title: r.title,
    message: r.message,
    leadId: r.leadId,
    repeat: r.repeat,
    weekdays: r.weekdays,
    everyNDays: r.everyNDays,
    timeHm: r.timeHm,
    nextRunAt: r.nextRunAt.toISOString(),
    lastSentAt: r.lastSentAt?.toISOString() ?? null,
    active: r.active,
    createdAt: r.createdAt.toISOString(),
  };
}

// ─── Okuma / yazma (sahip kontrollü) ───────────────────────────────────────
export async function listReminders(userId: string): Promise<ReminderDto[]> {
  const rows = await prisma.partnerReminder.findMany({
    where: { userId },
    orderBy: [{ active: "desc" }, { nextRunAt: "asc" }],
    take: MAX_REMINDERS_PER_USER,
    select: SELECT,
  });
  return rows.map(toDto);
}

async function assertOwnLead(userId: string, leadId: string): Promise<void> {
  const lead = await prisma.salesLead.findFirst({ where: { id: leadId, claimedById: userId }, select: { id: true } });
  if (!lead) throw new ReminderError("Bu numara sende değil", 404);
}

export async function createReminder(userId: string, input: ReminderCreateInput, now: Date = new Date()): Promise<ReminderDto> {
  const count = await prisma.partnerReminder.count({ where: { userId } });
  if (count >= MAX_REMINDERS_PER_USER) throw new ReminderError(`En fazla ${MAX_REMINDERS_PER_USER} hatırlatma kurabilirsin — eskileri sil`);
  if (input.leadId) await assertOwnLead(userId, input.leadId);

  const built = buildSchedule(input, now);
  if (!built.ok) throw new ReminderError(built.error);
  const row = await prisma.partnerReminder.create({
    data: {
      userId,
      title: input.title,
      message: input.message || null,
      leadId: input.leadId ?? null,
      repeat: built.value.repeat,
      weekdays: built.value.weekdays,
      everyNDays: built.value.everyNDays,
      timeHm: built.value.timeHm,
      nextRunAt: built.value.nextRunAt,
    },
    select: SELECT,
  });
  return toDto(row);
}

const SCHEDULE_KEYS = ["repeat", "weekdays", "everyNDays", "startDate", "timeHm", "runAt"] as const;

function mergeScheduleInput(existing: ReminderRow, patch: ReminderUpdateInput): ScheduleInput {
  const repeat = (patch.repeat ?? existing.repeat) as Repeat;
  const repeatChanged = patch.repeat !== undefined && patch.repeat !== existing.repeat;
  return {
    repeat,
    weekdays: patch.weekdays ?? (repeatChanged ? [] : existing.weekdays),
    everyNDays: patch.everyNDays ?? existing.everyNDays ?? undefined,
    startDate: patch.startDate ?? istanbulDayKeyOf(existing.nextRunAt),
    timeHm: patch.timeHm ?? existing.timeHm,
    runAt: patch.runAt,
    // Tarih değişmediyse ayın günü / yıllık gün saklı değerden gelir (kısa ayda kayma olmasın)
    storedWeekdays: repeatChanged || patch.startDate !== undefined || patch.runAt !== undefined ? undefined : existing.weekdays,
  };
}

export async function updateReminder(userId: string, id: string, patch: ReminderUpdateInput, now: Date = new Date()): Promise<ReminderDto> {
  const existing = await prisma.partnerReminder.findFirst({ where: { id, userId }, select: SELECT });
  if (!existing) throw new ReminderError("Hatırlatma bulunamadı", 404);

  const scheduleTouched = SCHEDULE_KEYS.some((k) => patch[k] !== undefined);
  const reactivated = patch.active === true && !existing.active;
  const data: Record<string, unknown> = {};
  if (patch.title !== undefined) data.title = patch.title;
  if (patch.message !== undefined) data.message = patch.message || null;
  if (patch.active !== undefined) data.active = patch.active;

  if (scheduleTouched || reactivated) {
    const built = buildSchedule(mergeScheduleInput(existing, patch), now);
    if (!built.ok) throw new ReminderError(built.error);
    Object.assign(data, {
      repeat: built.value.repeat,
      weekdays: built.value.weekdays,
      everyNDays: built.value.everyNDays,
      timeHm: built.value.timeHm,
      nextRunAt: built.value.nextRunAt,
    });
  }
  const row = await prisma.partnerReminder.update({ where: { id: existing.id }, data, select: SELECT });
  return toDto(row);
}

export async function deleteReminder(userId: string, id: string): Promise<void> {
  const res = await prisma.partnerReminder.deleteMany({ where: { id, userId } });
  if (res.count === 0) throw new ReminderError("Hatırlatma bulunamadı", 404);
}

/** Hemen gönder: zamanlamayı DEĞİŞTİRMEZ. Telegram bağlı olmalı. */
export async function sendReminderNow(userId: string, id: string): Promise<void> {
  const [reminder, user] = await Promise.all([
    prisma.partnerReminder.findFirst({ where: { id, userId }, select: { title: true, message: true } }),
    prisma.user.findUnique({ where: { id: userId }, select: { telegramChatId: true } }),
  ]);
  if (!reminder) throw new ReminderError("Hatırlatma bulunamadı", 404);
  if (!user?.telegramChatId) throw new ReminderError("Telegram bağlı değil — Bildirimler sekmesinden bağla");
  const ok = await sendTelegram(user.telegramChatId, reminderText(reminder.title, reminder.message), "ops");
  if (!ok) throw new ReminderError("Mesaj gönderilemedi — Telegram bağlantını kontrol et", 502);
}

// ─── Worker: vakti gelenleri gönder ────────────────────────────────────────
export interface DueRunResult {
  claimed: number;
  sent: number;
  skipped: number;
}

interface Recipient {
  telegramChatId: string | null;
  prefs: unknown;
}

async function loadRecipients(userIds: string[]): Promise<Map<string, Recipient>> {
  const users = await prisma.user.findMany({
    where: { id: { in: [...new Set(userIds)] } },
    select: { id: true, telegramChatId: true, partnerNotifyPrefs: true },
  });
  return new Map(users.map((u) => [u.id, { telegramChatId: u.telegramChatId, prefs: u.partnerNotifyPrefs }]));
}

/**
 * Önce zamanlamayı ilerlet (nextRunAt eski değerle eşleşmeli → çift gönderim olmaz), sonra gönder.
 * Gönderilemese de ilerler: bozuk bağlantı yüzünden her 5 dakikada yeniden denenmez.
 * lastSentAt = "son tetiklenme" (tercih kapalı ya da Telegram bağlı değilse mesaj gitmemiş olabilir).
 */
async function claimAndSend(r: ReminderRow, now: Date, recipients: Map<string, Recipient>, out: DueRunResult): Promise<void> {
  const next = computeNextRunAt(r, now);
  const res = await prisma.partnerReminder.updateMany({
    where: { id: r.id, nextRunAt: r.nextRunAt, active: true },
    data: next ? { nextRunAt: next, lastSentAt: now } : { active: false, lastSentAt: now },
  });
  if (res.count === 0) return;
  out.claimed++;

  const who = recipients.get(r.userId);
  if (!who?.telegramChatId || !isPrefEnabled(who.prefs, "reminder")) {
    out.skipped++;
    return;
  }
  const ok = await sendTelegram(who.telegramChatId, reminderText(r.title, r.message), "ops");
  if (ok) out.sent++;
  else out.skipped++;
}

export async function runDueReminders(now: Date = new Date()): Promise<DueRunResult> {
  const out: DueRunResult = { claimed: 0, sent: 0, skipped: 0 };
  for (let batch = 0; batch < MAX_BATCHES; batch++) {
    const due = await prisma.partnerReminder.findMany({
      where: { active: true, nextRunAt: { lte: now } },
      orderBy: { nextRunAt: "asc" },
      take: DUE_BATCH,
      select: SELECT,
    });
    if (due.length === 0) break;
    const recipients = await loadRecipients(due.map((d) => d.userId));
    for (const r of due) await claimAndSend(r, now, recipients, out);
    if (due.length < DUE_BATCH) break;
  }
  return out;
}
