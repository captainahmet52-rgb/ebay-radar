// kaptan-watch worker — 10 dakikada bir:
//   1) runTaskWatch: otomatik görevleri aç / kapat (yeni acil görev → Kaptan'a anında Telegram)
//   2) runSalesHousekeeping: satış havuzu bakımı
//   3) Telegram takvimi: 09:00 sabah özeti, 19:00 akşam kontrolü (günde bir kez, OpsSetting ile)
// Her adım kendi try/catch'inde: biri düşerse diğerleri yine çalışır.
import { Worker, Job } from "bullmq";
import type { ConnectionOptions } from "bullmq";
import { prisma } from "@/lib/prisma";
import { getOps, setOps } from "@/lib/ops/settings";
import { notifyOperators, notifyOwner } from "@/lib/ops/notify";
import { isTelegramConfigured, sendTelegram } from "@/lib/telegram";
import { istanbulDay, istanbulHour, telegramSlotFor, type TelegramSlot } from "@/lib/kaptan/day";
import { kaptanCounts } from "@/lib/kaptan/orders";
import { submittedUserIds } from "@/lib/kaptan/report";
import { runSalesHousekeeping } from "@/lib/kaptan/sales-jobs";
import { getSalesSummary } from "@/lib/kaptan/sales-stats";
import { runTaskWatch, taskCounts } from "@/lib/kaptan/tasks";
import type { KaptanWatchJobData } from "@/lib/queues";

const MAX_OPERATORS = 20;

const slotKey = (slot: TelegramSlot) => `kaptan:tg:${slot}`;

/** O gün bu slot gönderildi mi? Değilse "gönderildi" diye işaretler (en fazla bir kez gönderim). */
async function claimSlot(slot: TelegramSlot, day: string): Promise<boolean> {
  const done = await getOps<{ day?: string }>(slotKey(slot), {});
  if (done.day === day) return false;
  await setOps(slotKey(slot), { day, at: new Date().toISOString() });
  return true;
}

async function operatorsWithTelegram() {
  return prisma.user.findMany({
    where: { role: "operator", telegramChatId: { not: null } },
    select: { id: true, telegramChatId: true },
    take: MAX_OPERATORS,
  });
}

async function sendMorning(now: Date): Promise<void> {
  const [tasks, counts, ops] = await Promise.all([taskCounts(), kaptanCounts(), operatorsWithTelegram()]);
  if (ops.length === 0) return;
  // Günlük arama hedefi herkes için aynı: ilk Kaptan'ın özetinden okunur
  const sales = await getSalesSummary(ops[0].id, now).catch(() => null);
  const lines = [
    "☀️ Günaydın Kaptan! Bugünün özeti:",
    tasks.open > 0 ? `• Açık iş: ${tasks.open}${tasks.urgent > 0 ? ` (${tasks.urgent} acil)` : ""}` : "• Açık iş yok — sakin deniz",
    `• Elle bekleyen sipariş: ${counts.attention}`,
    sales ? `• Bugünkü arama hedefi: ${sales.dailyCallTarget} (havuzda ${sales.poolNew} yeni numara)` : null,
  ].filter((l): l is string => Boolean(l));
  const opts = { dedupeKey: `morning.${istanbulDay(now)}`, dedupeMs: 20 * 3600_000 };
  await notifyOperators(lines.join("\n"), opts);
  await notifyOwner("info", lines.join("\n"), opts);
}

async function sendEvening(now: Date, day: string): Promise<void> {
  const [tasks, ops] = await Promise.all([taskCounts(), operatorsWithTelegram()]);
  if (ops.length === 0) return;
  const submitted = await submittedUserIds(day, ops.map((o) => o.id));
  for (const op of ops) {
    if (!op.telegramChatId) continue;
    const parts: string[] = [];
    if (!submitted.has(op.id)) parts.push("• Günün raporunu henüz göndermedin");
    if (tasks.open > 0) parts.push(`• ${tasks.open} açık iş var${tasks.urgent > 0 ? ` (${tasks.urgent} acil)` : ""}`);
    if (parts.length === 0) continue;
    await sendTelegram(op.telegramChatId, `🌙 Akşam kontrolü, Kaptan:\n${parts.join("\n")}\nPanel: Bugün sekmesi.`, "ops");
  }
}

async function runTelegramSchedule(now: Date): Promise<string | null> {
  if (!isTelegramConfigured("ops")) return null;
  const slot = telegramSlotFor(istanbulHour(now));
  if (!slot) return null;
  const day = istanbulDay(now);
  if (!(await claimSlot(slot, day))) return null;
  if (slot === "morning") await sendMorning(now);
  else await sendEvening(now, day);
  return `${slot} gönderildi`;
}

async function step(name: string, errors: string[], run: () => Promise<unknown>): Promise<unknown> {
  try {
    return await run();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[kaptan-watch] ${name} hatası:`, msg);
    errors.push(`${name}: ${msg}`);
    return null;
  }
}

async function processKaptanWatch(job: Job<KaptanWatchJobData>): Promise<void> {
  const now = new Date();
  const errors: string[] = [];
  const watch = await step("görev nöbeti", errors, () => runTaskWatch(now));
  if (watch) await job.log(`görevler: ${JSON.stringify(watch)}`);
  await step("satış bakımı", errors, () => runSalesHousekeeping(now));
  const tg = await step("telegram takvimi", errors, () => runTelegramSchedule(now));
  if (tg) await job.log(String(tg));
  if (errors.length) await job.log(`hatalar: ${errors.join(" | ")}`);
}

export function createKaptanWatchWorker(connection: ConnectionOptions): Worker {
  const worker = new Worker<KaptanWatchJobData>("kaptan-watch", processKaptanWatch, { connection, concurrency: 1 });
  worker.on("failed", (job, err) => console.error(`[kaptan-watch] ✗ ${job?.name} | ${err.message}`));
  worker.on("error", (err) => console.error("[kaptan-watch] Worker hatası:", err));
  return worker;
}
