// Satış havuzu arka plan işleri — worker her 10 dakikada runSalesHousekeeping çağırır.
//   (a) paketi olmayan yeni kayıtları havuza al   (b) randevu hatırlatması
//   (c) 48 saattir aranmamış üstlenmeleri havuza geri ver
// Telefon/e-posta loglanmaz. Her adım ayrı try/catch: biri patlarsa diğerleri çalışır.

import { prisma } from "@/lib/prisma";
import { chunk, runBatched, DB_CHUNK, DB_CONCURRENCY } from "@/lib/batch";
import { notifyOwner } from "@/lib/ops/notify";
import { notifyUserTelegram } from "@/lib/telegram";
import { STALE_CLAIM_HOURS } from "@/lib/kaptan/sales-core";

const SIGNUP_WINDOW_DAYS = 14;
const SIGNUP_PAGE = 200;
const SIGNUP_MAX_PAGES = 5;
const REMINDER_TAKE = 100;
const STALE_TAKE = 200;

function adminEmails(): string[] {
  return (process.env.ADMIN_EMAIL ?? "").split(",").map((e) => e.trim()).filter(Boolean);
}

function formatDateTr(d: Date): string {
  return d.toLocaleDateString("tr-TR", { timeZone: "Europe/Istanbul", day: "2-digit", month: "2-digit", year: "numeric" });
}

/**
 * "Aktif ücretli paketi yok" = User.lemonSqueezySubscriptionId yok VE hiçbir eBay / Amazon /
 * Shopify mağazasında paidUntil > şimdi yok. (Deneme süresi ücretli paket sayılmaz.)
 */
export async function importSignupLeads(now: Date): Promise<number> {
  const since = new Date(now.getTime() - SIGNUP_WINDOW_DAYS * 24 * 3600_000);
  const paid = { some: { paidUntil: { gt: now } } };
  const admins = adminEmails();
  let imported = 0;
  let cursor: string | undefined;

  for (let page = 0; page < SIGNUP_MAX_PAGES; page++) {
    const users = await prisma.user.findMany({
      where: {
        createdAt: { gte: since },
        role: "user",
        lemonSqueezySubscriptionId: null,
        ...(admins.length ? { email: { notIn: admins } } : {}),
        NOT: [{ ebayAccounts: paid }, { amazonAccounts: paid }, { shopifyAccounts: paid }],
      },
      orderBy: { id: "asc" },
      take: SIGNUP_PAGE,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: {
        id: true,
        email: true,
        createdAt: true,
        ebayAccounts: { take: 1, select: { id: true } },
        amazonAccounts: { take: 1, select: { id: true } },
        shopifyAccounts: { take: 1, select: { id: true } },
      },
    });
    if (users.length === 0) break;
    cursor = users[users.length - 1].id;

    const known = new Set<string>();
    for (const part of chunk(users.map((u) => u.id), DB_CHUNK)) {
      const rows = await prisma.salesLead.findMany({ where: { sourceUserId: { in: part } }, select: { sourceUserId: true } });
      for (const r of rows) if (r.sourceUserId) known.add(r.sourceUserId);
    }
    const fresh = users.filter((u) => !known.has(u.id));
    if (fresh.length > 0) {
      const res = await prisma.salesLead.createMany({
        skipDuplicates: true,
        data: fresh.map((u) => ({
          name: null,
          email: u.email,
          source: "signup",
          market: u.ebayAccounts.length ? "ebay" : u.amazonAccounts.length ? "amazon" : u.shopifyAccounts.length ? "shopify" : "general",
          customerNote: `${formatDateTr(u.createdAt)} tarihinde kayıt oldu, aktif paketi yok`,
          sourceUserId: u.id,
        })),
      });
      imported += res.count;
    }
    if (users.length < SIGNUP_PAGE) break;
  }
  return imported;
}

/** Randevu vakti gelen numaralar için Kaptan'a + sahibe bir kez haber verir. */
export async function sendAppointmentReminders(now: Date): Promise<number> {
  const due = await prisma.salesLead.findMany({
    where: { status: "appointment", appointmentAt: { lte: now }, remindedAt: null, claimedById: { not: null } },
    take: REMINDER_TAKE,
    select: { id: true, name: true, claimedById: true },
  });
  let sent = 0;
  await runBatched(due, DB_CONCURRENCY, async (lead) => {
    // Önce işaretle (yarışta ikinci bildirim gitmesin)
    const mark = await prisma.salesLead.updateMany({ where: { id: lead.id, remindedAt: null, status: "appointment" }, data: { remindedAt: now } });
    if (mark.count === 0 || !lead.claimedById) return;
    const who = lead.name?.trim() || "bir müşteri";
    await notifyUserTelegram(lead.claimedById, `📞 Randevu vakti: ${who} — şimdi ara`);
    await notifyOwner("info", `📞 Randevu vakti geldi: ${who}`);
    sent++;
  });
  return sent;
}

/** STALE_CLAIM_HOURS saattir üstlenilmiş ama üstlenmeden sonra hiç görüşme kaydı yok → havuza. */
export async function releaseStaleClaims(now: Date): Promise<number> {
  const cutoff = new Date(now.getTime() - STALE_CLAIM_HOURS * 3600_000);
  const stale = await prisma.salesLead.findMany({
    where: { status: "claimed", claimedAt: { lt: cutoff } },
    take: STALE_TAKE,
    select: { id: true, claimedAt: true },
  });
  if (stale.length === 0) return 0;

  const touched = new Set<string>();
  for (const part of chunk(stale.map((s) => s.id), DB_CHUNK)) {
    const logs = await prisma.salesCallLog.findMany({ where: { leadId: { in: part } }, select: { leadId: true, createdAt: true } });
    const claimedAt = new Map(stale.map((s) => [s.id, s.claimedAt]));
    for (const l of logs) {
      const c = claimedAt.get(l.leadId);
      if (c && l.createdAt >= c) touched.add(l.leadId);
    }
  }
  const toRelease = stale.filter((s) => !touched.has(s.id));
  let released = 0;
  await runBatched(toRelease, DB_CONCURRENCY, async (s) => {
    const res = await prisma.salesLead.updateMany({
      where: { id: s.id, status: "claimed", claimedAt: s.claimedAt },
      data: { status: "pool", claimedById: null, claimedAt: null },
    });
    released += res.count;
  });
  return released;
}

async function step(name: string, fn: () => Promise<number>): Promise<void> {
  try {
    const n = await fn();
    if (n > 0) console.log(`[sales-housekeeping] ${name}: ${n}`);
  } catch (err) {
    console.error(`[sales-housekeeping] ${name} hata:`, err instanceof Error ? err.message : "bilinmeyen hata");
  }
}

export async function runSalesHousekeeping(now: Date = new Date()): Promise<void> {
  await step("kayıt içe aktarma", () => importSignupLeads(now));
  await step("randevu hatırlatma", () => sendAppointmentReminders(now));
  await step("eski üstlenme serbest", () => releaseStaleClaims(now));
}
