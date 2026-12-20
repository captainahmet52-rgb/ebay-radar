// Operasyon nöbetçisi (her 10 dk) + akşam özeti. Telegram:
//   SAHİP  🔴 bot durdu · eklenti düştü/CAPTCHA · kapasite yetmiyor
//          🟡 yeni satış · yeni kullanıcı · bakiye yüklendi
//          📊 her akşam günün özeti
//   KAPTAN bot durdu · eklenti düştü · bekleyen iş hatırlatması (para/kişi bilgisi yok)

import { prisma } from "@/lib/prisma";
import { getBotHeartbeats, getOps, isBotOnline, setOps, type BotHeartbeat } from "@/lib/ops/settings";
import { BOT_MARKETS, type BotMarket } from "@/lib/order-bot/market";
import { notifyOperators, notifyOwner } from "@/lib/ops/notify";
import { kaptanCounts, absorbedThisMonth } from "@/lib/kaptan/orders";
import { chargeLate } from "@/lib/order-bot/late-charge";
import { scannerSummary, listAgents } from "@/lib/scanner/agents";

const AGENT_DOWN_MS = 20 * 60_000;
const LAST_RUN_KEY = "watch.lastRun";
const fmt = (n: number) => `$${n.toFixed(2)}`;

/** Bu ülkenin botuna ait iş var mı: bekleyen sipariş (doğrulanmış, bot açık), verilmekte olan ya da takip bekleyen. */
async function marketHasWork(market: BotMarket): Promise<boolean> {
  const mine = market === "US" ? { OR: [{ botMarket: "US" }, { botMarket: null }] } : { botMarket: market };
  const n = await prisma.order.count({
    where: {
      OR: [
        {
          managedStatus: "awaiting_admin",
          fulfillmentStatus: "verified",
          trackingNumber: null,
          amazonOrderId: null,
          autoOrderStatus: null,
          user: { botAutoOrder: true },
          listing: { product: { amazonMarket: market } },
        },
        { AND: [{ managedStatus: "bot_placing" }, mine] },
        {
          AND: [
            { placedBy: "bot", amazonOrderId: { not: null }, trackingNumber: null, fulfillmentStatus: { notIn: ["cancelled", "fulfilled"] } },
            mine,
          ],
        },
      ],
    },
  });
  return n > 0;
}

/**
 * Her ülkenin botu ayrı izlenir. Uyarı: o ülkede iş varsa YA DA o ülkenin botu daha önce bağlanmışsa
 * (hiç kurulmamış UK botu + UK işi yok → sessiz).
 */
export async function checkBot(now: Date) {
  const inUse = await prisma.user.count({ where: { botAutoOrder: true } });
  const hbs = await getBotHeartbeats();
  for (const market of BOT_MARKETS) {
    const hb = hbs[market];
    if (isBotOnline(hb, now)) continue;
    const hasWork = await marketHasWork(market);
    if (!hasWork && !(hb && inUse)) continue;
    const last = hb?.at ? new Date(hb.at) : null;
    const text = last
      ? `${market} sipariş botu ${Math.round((now.getTime() - last.getTime()) / 60_000)} dk'dır ses vermiyor. VDS'teki ${market} Chrome'u kapanmış ya da eklenti durmuş olabilir — ${market} siparişleri bekliyor.`
      : `${market} siparişi bekliyor, ${market} botu kapalı (hiç bağlanmadı). VDS'te ${market} Amazon hesabıyla sipariş botu eklentisini kurup aç.`;
    const opts = { dedupeKey: `bot.down.${market}`, dedupeMs: 2 * 3600_000 };
    await notifyOwner("urgent", text, opts);
    await notifyOperators(text, opts);
  }
}

/** Günlük özet satırları: her ülkenin botu ayrı. */
export function botSummaryLines(hbs: Record<BotMarket, BotHeartbeat | null>, now: Date): string[] {
  return BOT_MARKETS.map((m) => {
    const state = isBotOnline(hbs[m], now) ? "çalışıyor ✅" : hbs[m] ? "SES YOK ❌" : "hiç bağlanmadı ➖";
    return `Bot ${m}: ${state}`;
  });
}

async function checkAgents(now: Date) {
  const agents = await listAgents();
  for (const a of agents) {
    if (a.status === "disabled" || !a.lastSeenAt) continue;
    const gone = now.getTime() - new Date(a.lastSeenAt).getTime();
    if (gone < AGENT_DOWN_MS || gone > 7 * 24 * 3600_000) continue;
    const text = `Eklenti durdu: ${a.name}${a.vds ? ` (${a.vds})` : ""} · ${a.roleLabel} ${a.market} — ${Math.round(gone / 60_000)} dk'dır ses yok. VDS'i kontrol et.`;
    await notifyOperators(text, { dedupeKey: `agent.down.${a.id}`, dedupeMs: 3 * 3600_000 });
    await notifyOwner("urgent", text, { dedupeKey: `agent.down.${a.id}`, dedupeMs: 3 * 3600_000 });
  }
  const summary = await scannerSummary();
  for (const m of summary.markets) {
    if (m.enough || m.stockAgents === 0) continue;
    await notifyOwner(
      "urgent",
      `Stok kontrol kapasitesi yetmiyor (${m.market}): ${m.products} ürün, ${m.stockAgents} eklenti (günde ~${m.dailyCapacity}). ${m.needAgents} eklenti daha lazım — yeni VDS ekle. Yoksa 24 saat kuralı yüzünden farkı sen ödersin.`,
      { dedupeKey: `capacity.${m.market}`, dedupeMs: 24 * 3600_000 }
    );
  }
}

async function remindKaptan() {
  const c = await kaptanCounts();
  if (c.attention > 0) {
    const text = `Bekleyen iş: ${c.attention} sipariş elle verilmeyi / kontrol edilmeyi bekliyor → Kaptan Paneli.`;
    await notifyOperators(text, { dedupeKey: "kaptan.reminder", dedupeMs: 2 * 3600_000 });
    await notifyOwner("info", text, { dedupeKey: "kaptan.reminder", dedupeMs: 2 * 3600_000 });
  }
}

const DUE_BATCH = 50;

/**
 * Verilmiş ama bakiye yetmediği için çekilemeyen siparişleri (botChargeDueUsd) tahsil eder:
 * satıcı bakiye yüklediyse tek transaction'da atomik düşüm + ledger. Yetmeyene dokunulmaz.
 */
export async function collectDueCharges(): Promise<number> {
  const rows = await prisma.order.findMany({
    where: { botChargeDueUsd: { gt: 0 }, botReservedUsd: null },
    orderBy: { autoOrderedAt: "asc" },
    take: DUE_BATCH,
    select: { id: true, userId: true, ebayOrderId: true, botChargeDueUsd: true, user: { select: { creditBalanceUsd: true } } },
  });
  let collected = 0;
  for (const o of rows) {
    const due = o.botChargeDueUsd ?? 0;
    if (due <= 0 || (o.user.creditBalanceUsd ?? 0) < due) continue; // bakiye henüz yetmiyor
    const outcome = await prisma.$transaction((tx) =>
      chargeLate(tx, { orderId: o.id, userId: o.userId, chargeUsd: due, note: "Auto order: bekleyen tahsilat (bakiye yüklendi)" })
    );
    if (outcome !== "paid") continue;
    collected++;
    await notifyOwner("info", `Bekleyen tahsilat çekildi: #${o.ebayOrderId ?? o.id.slice(-6)} · ${fmt(due)}`);
  }
  return collected;
}

async function infoSince(since: Date) {
  const [orders, users] = await Promise.all([
    prisma.order.findMany({
      where: { createdAt: { gt: since } },
      select: { soldPrice: true, user: { select: { botAutoOrder: true } } },
      take: 500,
    }),
    prisma.user.findMany({ where: { createdAt: { gt: since } }, select: { email: true }, take: 20 }),
  ]);
  if (orders.length) {
    const total = orders.reduce((s, o) => s + (o.soldPrice ?? 0), 0);
    const auto = orders.filter((o) => o.user.botAutoOrder).length;
    await notifyOwner("info", `Yeni satış: ${orders.length} sipariş · ${fmt(total)}${auto ? ` · ${auto} tanesi auto order` : ""}`);
  }
  for (const u of users) await notifyOwner("info", `Yeni kullanıcı kaydoldu: ${u.email}`);
  // Bakiye yüklemeleri artık admin/credit rotasından anında bildirilir (owner-events) — burada tekrar yok
}

export async function runOpsWatch(now = new Date()) {
  const last = await getOps<{ at?: string }>(LAST_RUN_KEY, {});
  // İlk çalışmada geçmişi Telegram'a dökme: yalnız son 10 dk
  const since = last.at ? new Date(last.at) : new Date(now.getTime() - 10 * 60_000);
  await setOps(LAST_RUN_KEY, { at: now.toISOString() });
  const steps: [string, () => Promise<void>][] = [
    ["bot", () => checkBot(now)],
    ["agents", () => checkAgents(now)],
    ["kaptan", remindKaptan],
    ["tahsilat", async () => void (await collectDueCharges())],
    ["info", () => infoSince(since)],
  ];
  const errors: string[] = [];
  for (const [name, fn] of steps) {
    try {
      await fn();
    } catch (err) {
      errors.push(`${name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return errors;
}

export async function sendDailySummary(now = new Date()) {
  const dayStart = new Date(now.getTime() - 24 * 3600_000);
  const [sales, autoPlaced, absorbedToday, counts, scanners, hb, month, leadSales, topups] = await Promise.all([
    prisma.order.aggregate({ where: { createdAt: { gte: dayStart } }, _count: { _all: true }, _sum: { soldPrice: true } }),
    prisma.order.groupBy({
      by: ["placedBy"],
      where: { autoOrderedAt: { gte: dayStart }, placedBy: { in: ["bot", "operator"] } },
      _count: { _all: true },
    }),
    prisma.order.aggregate({ where: { autoOrderedAt: { gte: dayStart }, botAbsorbedUsd: { gt: 0 } }, _sum: { botAbsorbedUsd: true } }),
    kaptanCounts(),
    scannerSummary(),
    getBotHeartbeats(),
    absorbedThisMonth(now),
    prisma.salesCallLog.count({ where: { outcome: "sold", createdAt: { gte: dayStart } } }),
    prisma.creditTransaction.aggregate({ where: { type: "topup", createdAt: { gte: dayStart } }, _sum: { amountUsd: true }, _count: { _all: true } }),
  ]);
  const byBot = autoPlaced.find((r) => r.placedBy === "bot")?._count._all ?? 0;
  const byOp = autoPlaced.find((r) => r.placedBy === "operator")?._count._all ?? 0;
  const lines = [
    `Satış: ${sales._count._all} sipariş · ${fmt(sales._sum.soldPrice ?? 0)}`,
    `Kaptan satışı: ${leadSales} müşteri kazanıldı · Bakiye yüklemeleri: ${fmt(topups._sum.amountUsd ?? 0)} (${topups._count._all} işlem)`,
    `Auto order: bot ${byBot} · Kaptan ${byOp} · bekleyen iş ${counts.attention} · sırada ${counts.queue}`,
    `Stok kontrol hatası farkı: bugün ${fmt(absorbedToday._sum.botAbsorbedUsd ?? 0)} · bu ay ${fmt(month.totalUsd)} (${month.orders} sipariş)`,
    ...botSummaryLines(hb, now),
    `Eklentiler: ${scanners.online}/${scanners.total} açık · bugün ${scanners.today} sayfa · CAPTCHA/dinlenen ${scanners.captcha}`,
    ...scanners.markets.map((m) => `  ${m.market}: ${m.products} ürün · kapasite ${m.dailyCapacity}/gün ${m.enough ? "✅" : "⚠️ yetmiyor"}`),
  ];
  await notifyOwner("summary", lines.join("\n"));
}
