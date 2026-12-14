// GET /api/kaptan/status — Kaptan Paneli üst şeridi + sekme rozetleri: bot nabzı, iş sayıları, eklenti özeti.
//   Her zaman: counts (elle bakılacak sipariş...), tasks { open, urgent }, bot, scanners, firstName, telegram.
//   ?full=1 (Bugün sayfası): + capacities, fleetPlan (filo planı), sales (satış özeti), openTasks (kısa liste).
// Para bilgisi (bu ay ödenen fark) yalnız admin'e döner; sipariş tutarı hiç dönmez.
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireKaptan } from "@/lib/kaptan/access";
import { firstNameFromEmail } from "@/lib/kaptan/day";
import { absorbedThisMonth, chargeDueSummary, kaptanCounts } from "@/lib/kaptan/orders";
import { listTasks, taskCounts } from "@/lib/kaptan/tasks";
import { getCapacityWithAgents } from "@/lib/kaptan/capacity";
import { getFleetPlan } from "@/lib/kaptan/fleet-plan-load";
import { alertedList, loadAlerts } from "@/lib/kaptan/agent-alert-load";
import { getSalesSummary } from "@/lib/kaptan/sales-stats";
import { getOps, OPS_KEYS, type BotHeartbeat } from "@/lib/ops/settings";
import { scannerSummary } from "@/lib/scanner/agents";

const BOT_DOWN_MS = 15 * 60_000;
const OPEN_TASKS_PREVIEW = 8;

/** Bir blok hata verirse tüm durum çökmesin: null döner, sunucuda loglanır. */
async function soft<T>(label: string, run: () => Promise<T>): Promise<T | null> {
  try {
    return await run();
  } catch (err) {
    console.error(`[kaptan/status] ${label} alınamadı:`, err instanceof Error ? err.message : err);
    return null;
  }
}

export const GET = requireKaptan(async (req, { role, userId }) => {
  const full = req.nextUrl.searchParams.get("full") === "1";
  const now = new Date();
  const [counts, hb, scanners, tasks, user] = await Promise.all([
    kaptanCounts(),
    getOps<BotHeartbeat | null>(OPS_KEYS.botHeartbeat, null),
    scannerSummary(),
    soft("görev sayıları", taskCounts),
    prisma.user.findUnique({ where: { id: userId }, select: { email: true, telegramChatId: true } }),
  ]);
  const lastSeen = hb?.at ? new Date(hb.at) : null;

  const extra = full
    ? await (async () => {
        const [capData, sales, taskList] = await Promise.all([
          soft("kapasite", getCapacityWithAgents),
          soft("satış özeti", () => getSalesSummary(userId, now)),
          soft("görev listesi", () => listTasks(now)),
        ]);
        const stuckAgents = capData ? alertedList(capData.rows, await loadAlerts(capData.rows, capData.capacity, capData.now).catch(() => new Map())) : [];
        const fleetPlan = capData ? await soft("filo planı", () => getFleetPlan(capData.rows, capData.capacity, capData.now)) : null;
        return {
          capacities: capData?.capacity ?? null,
          fleetPlan,
          stuckAgents,
          sales,
          openTasks: taskList
            ? taskList.open.slice(0, OPEN_TASKS_PREVIEW).map((t) => ({ id: t.id, title: t.title, priority: t.priority, daysOpen: t.daysOpen }))
            : null,
        };
      })()
    : {};

  return NextResponse.json({
    role,
    firstName: firstNameFromEmail(user?.email),
    telegramConnected: Boolean(user?.telegramChatId),
    counts,
    tasks: tasks ?? { open: 0, urgent: 0 },
    bot: {
      lastSeenAt: lastSeen,
      online: Boolean(lastSeen && now.getTime() - lastSeen.getTime() < BOT_DOWN_MS),
      busy: hb?.busy ?? false,
      version: hb?.version ?? null,
    },
    scanners,
    absorbed: role === "admin" ? await absorbedThisMonth() : null,
    // Verilmiş ama bakiye yetmediği için çekilemeyen tutar — yalnız admin
    chargeDue: role === "admin" ? await chargeDueSummary() : null,
    ...extra,
  });
});
