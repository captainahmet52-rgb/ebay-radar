// Partner akşam koçu — veritabanı + yapay zeka. Kurallar coach-core.ts'te (saf, testli).
// Model/istemci deseni projedeki diğer yapay zeka çağrılarıyla aynı (kaptan/assistant.ts).
// ANTHROPIC_API_KEY yoksa ya da çağrı düşerse düz şablon metni kullanılır.

import Anthropic from "@anthropic-ai/sdk";
import { prisma } from "@/lib/prisma";
import { sendTelegram } from "@/lib/telegram";
import { istanbulDay, istanbulDayStart, istanbulHour, addDays } from "@/lib/kaptan/day";
import { isPrefEnabled } from "@/lib/partner/notify-pref";
import {
  COACH_SYSTEM_PROMPT,
  clampText,
  coachUserPrompt,
  isCoachWindow,
  summarizeLeads,
  templateCoachText,
  type DayStats,
} from "@/lib/partner/coach-core";

export { templateCoachText, isCoachWindow } from "@/lib/partner/coach-core";
export type { DayStats } from "@/lib/partner/coach-core";

const MODEL = "claude-haiku-4-5"; // diğer modüllerle aynı (maliyet-öncelikli karar)
const MAX_TOKENS = 700;
const CLIENT_TIMEOUT_MS = 45_000;
const PARTNER_BATCH = 50;
const MAX_PARTNER_BATCHES = 20;
const OPEN_LEADS_TAKE = 20;
export const COACH_HISTORY_TAKE = 30;

// ─── Gün istatistiği ───────────────────────────────────────────────────────
export async function buildDayStats(userId: string, day: string, now: Date = new Date()): Promise<DayStats> {
  const start = istanbulDayStart(day);
  const end = istanbulDayStart(addDays(day, 1));

  const [grouped, leads] = await Promise.all([
    prisma.salesCallLog.groupBy({
      by: ["outcome"],
      where: { userId, createdAt: { gte: start, lt: end } },
      _count: { _all: true },
    }),
    prisma.salesLead.findMany({
      where: { claimedById: userId, status: { in: ["claimed", "appointment"] } },
      orderBy: { claimedAt: "asc" },
      take: OPEN_LEADS_TAKE,
      select: {
        name: true,
        status: true,
        claimedAt: true,
        appointmentAt: true,
        calls: { orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } },
      },
    }),
  ]);

  const outcomes: Record<string, number> = {};
  let calls = 0;
  for (const g of grouped) {
    outcomes[g.outcome] = g._count._all;
    calls += g._count._all;
  }
  const summary = summarizeLeads(
    leads.map((l) => ({ name: l.name, status: l.status, claimedAt: l.claimedAt, appointmentAt: l.appointmentAt, lastCallAt: l.calls[0]?.createdAt ?? null })),
    day,
    now
  );
  return { day, calls, outcomes, sold: outcomes.sold ?? 0, appointmentsMade: outcomes.appointment ?? 0, ...summary };
}

// ─── Metin üretimi ─────────────────────────────────────────────────────────
async function callModel(stats: DayStats): Promise<string> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY tanımlı değil");
  const client = new Anthropic({ apiKey, timeout: CLIENT_TIMEOUT_MS, maxRetries: 1 });
  const res = await client.messages.create({
    model: MODEL,
    max_tokens: MAX_TOKENS,
    system: COACH_SYSTEM_PROMPT,
    messages: [{ role: "user", content: coachUserPrompt(stats) }],
  });
  const text = res.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("")
    .trim();
  if (!text) throw new Error("boş cevap");
  return text;
}

/** Yapay zeka (Haiku) → hata/anahtar yoksa şablon. Her zaman ≤ 1200 karakter. */
export async function generateCoachText(stats: DayStats): Promise<string> {
  if (!process.env.ANTHROPIC_API_KEY) return templateCoachText(stats);
  try {
    return clampText(await callModel(stats));
  } catch (err) {
    console.error("[partner-coach] yapay zeka metni üretilemedi, şablon kullanılıyor:", err instanceof Error ? err.message : "bilinmeyen hata");
    return templateCoachText(stats);
  }
}

// ─── Worker: akşam raporları ───────────────────────────────────────────────
export interface CoachRunResult {
  created: number;
  sent: number;
  skipped: number;
}

interface PartnerRow {
  id: string;
  telegramChatId: string | null;
  partnerNotifyPrefs: unknown;
}

function reportMessage(day: string, text: string): string {
  return `🧭 Koç raporu · ${day}\n\n${text}`;
}

async function markSent(reportId: string, now: Date): Promise<void> {
  await prisma.partnerCoachReport.updateMany({ where: { id: reportId, sentAt: null }, data: { sentAt: now } });
}

async function createReportOnce(userId: string, day: string, stats: DayStats): Promise<{ id: string; text: string } | null> {
  const text = await generateCoachText(stats);
  try {
    const row = await prisma.partnerCoachReport.create({
      data: { userId, day, stats: JSON.parse(JSON.stringify(stats)), text },
      select: { id: true },
    });
    return { id: row.id, text };
  } catch (err) {
    // Benzersiz anahtar (userId, day): aynı anda başka koşu zaten yazdı → çift rapor olmaz
    if (typeof err === "object" && err !== null && (err as { code?: string }).code === "P2002") return null;
    throw err;
  }
}

async function processPartner(p: PartnerRow, day: string, now: Date, existing: Map<string, { id: string; text: string; sentAt: Date | null }>, out: CoachRunResult): Promise<void> {
  let report = existing.get(p.id) ?? null;
  if (report?.sentAt) return;
  if (!report) {
    const created = await createReportOnce(p.id, day, await buildDayStats(p.id, day, now));
    if (!created) return;
    out.created++;
    report = { id: created.id, text: created.text, sentAt: null };
  }
  // Telegram bağlı değilse rapor panelde durur; sonradan bağlarsa pencere içinde yine gönderilir
  if (!p.telegramChatId) {
    out.skipped++;
    return;
  }
  const ok = await sendTelegram(p.telegramChatId, reportMessage(day, report.text), "ops");
  if (!ok) {
    out.skipped++;
    return;
  }
  await markSent(report.id, now);
  out.sent++;
}

export async function runCoachReports(now: Date = new Date()): Promise<CoachRunResult> {
  const out: CoachRunResult = { created: 0, sent: 0, skipped: 0 };
  if (!isCoachWindow(istanbulHour(now))) return out;
  const day = istanbulDay(now);

  let cursor: string | undefined;
  for (let batch = 0; batch < MAX_PARTNER_BATCHES; batch++) {
    const partners: PartnerRow[] = await prisma.user.findMany({
      where: { isAffiliate: true },
      orderBy: { id: "asc" },
      take: PARTNER_BATCH,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: { id: true, telegramChatId: true, partnerNotifyPrefs: true },
    });
    if (partners.length === 0) break;
    cursor = partners[partners.length - 1].id;

    const wanted = partners.filter((p) => isPrefEnabled(p.partnerNotifyPrefs, "coach"));
    const rows = await prisma.partnerCoachReport.findMany({
      where: { day, userId: { in: wanted.map((p) => p.id) } },
      select: { id: true, userId: true, text: true, sentAt: true },
    });
    const existing = new Map(rows.map((r) => [r.userId, { id: r.id, text: r.text, sentAt: r.sentAt }]));
    for (const p of wanted) await processPartner(p, day, now, existing, out);
    if (partners.length < PARTNER_BATCH) break;
  }
  return out;
}

export async function listCoachReports(userId: string) {
  const rows = await prisma.partnerCoachReport.findMany({
    where: { userId },
    orderBy: { day: "desc" },
    take: COACH_HISTORY_TAKE,
    select: { id: true, day: true, text: true, stats: true, sentAt: true, createdAt: true },
  });
  return rows.map((r) => ({ id: r.id, day: r.day, text: r.text, stats: r.stats, sentAt: r.sentAt?.toISOString() ?? null, createdAt: r.createdAt.toISOString() }));
}
