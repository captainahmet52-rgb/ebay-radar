// Satış havuzu — veritabanı işlemleri. Kurallar sales-core.ts'te (saf, testli).
// Gizlilik: telefon/e-posta loglanmaz; havuzda maskeli döner; tam hali yalnız üstlenene gider.

import { prisma } from "@/lib/prisma";
import { notifyOwnerSale } from "@/lib/ops/owner-events";
import {
  LEAD_MARKETS,
  MARKET_LABEL,
  MAX_OPEN_LEADS,
  applyOutcome,
  canClaimMore,
  istanbulDayStart,
  maskEmail,
  maskPhone,
  normalizePhone,
  sourceText,
  type LeadMarket,
  type LeadStatus,
  type Outcome,
} from "@/lib/kaptan/sales-core";

export class SalesError extends Error {
  constructor(
    message: string,
    readonly status = 400
  ) {
    super(message);
  }
}

const POOL_TAKE = 100;
const ADMIN_CLAIMED_TAKE = 200;
const CALLS_PER_LEAD = 10;
export const HISTORY_PAGE_SIZE = 50;
const OPEN_STATUSES: LeadStatus[] = ["claimed", "appointment"];

// ─── Okuma ─────────────────────────────────────────────────────────────────
export interface MyLead {
  id: string;
  name: string | null;
  phone: string | null;
  email: string | null;
  market: string;
  source: string;
  sourceText: string;
  round: number;
  status: string;
  customerNote: string | null;
  createdAt: string;
  appointmentAt: string | null;
  calls: { id: string; outcome: string; note: string | null; createdAt: string }[];
}

export async function listMine(userId: string): Promise<MyLead[]> {
  const rows = await prisma.salesLead.findMany({
    where: { claimedById: userId, status: { in: OPEN_STATUSES } },
    orderBy: { claimedAt: "asc" },
    take: MAX_OPEN_LEADS + 5,
    select: {
      id: true,
      name: true,
      phone: true,
      email: true,
      market: true,
      source: true,
      round: true,
      status: true,
      customerNote: true,
      createdAt: true,
      appointmentAt: true,
      calls: { orderBy: { createdAt: "desc" }, take: CALLS_PER_LEAD, select: { id: true, outcome: true, note: true, createdAt: true } },
    },
  });
  return rows.map((r) => ({
    ...r,
    sourceText: sourceText(r.source),
    createdAt: r.createdAt.toISOString(),
    appointmentAt: r.appointmentAt?.toISOString() ?? null,
    calls: r.calls.map((c) => ({ ...c, createdAt: c.createdAt.toISOString() })),
  }));
}

export interface PoolLead {
  id: string;
  name: string | null;
  phoneMasked: string | null;
  emailMasked: string | null;
  market: string;
  source: string;
  sourceText: string;
  round: number;
  createdAt: string;
}

export interface PoolView {
  leads: PoolLead[];
  counts: Record<"all" | LeadMarket, number>;
}

export async function listPool(market: "all" | LeadMarket): Promise<PoolView> {
  const [rows, grouped] = await Promise.all([
    prisma.salesLead.findMany({
      where: { status: "pool", ...(market === "all" ? {} : { market }) },
      orderBy: { createdAt: "desc" },
      take: POOL_TAKE,
      select: { id: true, name: true, phone: true, email: true, market: true, source: true, round: true, createdAt: true },
    }),
    prisma.salesLead.groupBy({ by: ["market"], where: { status: "pool" }, _count: { _all: true } }),
  ]);
  const counts = Object.fromEntries(LEAD_MARKETS.map((m) => [m, 0])) as Record<LeadMarket, number>;
  let all = 0;
  for (const g of grouped) {
    all += g._count._all;
    if ((LEAD_MARKETS as readonly string[]).includes(g.market)) counts[g.market as LeadMarket] = g._count._all;
  }
  return {
    counts: { all, ...counts },
    leads: rows.map((r) => ({
      id: r.id,
      name: r.name,
      phoneMasked: maskPhone(r.phone),
      emailMasked: maskEmail(r.email),
      market: r.market,
      source: r.source,
      sourceText: sourceText(r.source),
      round: r.round,
      createdAt: r.createdAt.toISOString(),
    })),
  };
}

export interface AdminClaimedLead {
  id: string;
  name: string | null;
  phoneMasked: string | null;
  market: string;
  status: string;
  claimedBy: string;
  claimedAt: string | null;
  appointmentAt: string | null;
}

/** Yalnız admin: bütün üstlenilmiş numaralar + kim üstlenmiş. */
export async function listAllClaimed(): Promise<AdminClaimedLead[]> {
  const rows = await prisma.salesLead.findMany({
    where: { status: { in: OPEN_STATUSES }, claimedById: { not: null } },
    orderBy: { claimedAt: "asc" },
    take: ADMIN_CLAIMED_TAKE,
    select: { id: true, name: true, phone: true, market: true, status: true, claimedById: true, claimedAt: true, appointmentAt: true },
  });
  const ids = [...new Set(rows.map((r) => r.claimedById).filter((v): v is string => Boolean(v)))];
  const users = ids.length ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, email: true } }) : [];
  const emailById = new Map(users.map((u) => [u.id, u.email]));
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    phoneMasked: maskPhone(r.phone),
    market: r.market,
    status: r.status,
    claimedBy: emailById.get(r.claimedById ?? "") ?? "bilinmiyor",
    claimedAt: r.claimedAt?.toISOString() ?? null,
    appointmentAt: r.appointmentAt?.toISOString() ?? null,
  }));
}

export interface HistoryItem {
  id: string;
  outcome: string;
  note: string | null;
  createdAt: string;
  leadName: string | null;
  market: string | null;
}

export async function listHistory(userId: string, page: number): Promise<{ items: HistoryItem[]; hasMore: boolean }> {
  const rows = await prisma.salesCallLog.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    skip: Math.max(0, page) * HISTORY_PAGE_SIZE,
    take: HISTORY_PAGE_SIZE + 1,
    select: { id: true, outcome: true, note: true, createdAt: true, lead: { select: { name: true, market: true } } },
  });
  return {
    hasMore: rows.length > HISTORY_PAGE_SIZE,
    items: rows.slice(0, HISTORY_PAGE_SIZE).map((r) => ({
      id: r.id,
      outcome: r.outcome,
      note: r.note,
      createdAt: r.createdAt.toISOString(),
      leadName: r.lead?.name ?? null,
      market: r.lead?.market ?? null,
    })),
  };
}

// ─── Yazma ─────────────────────────────────────────────────────────────────
/** Atomik üstlenme: ilk gelen kazanır. Kişi başı en fazla MAX_OPEN_LEADS açık numara. */
export async function claimLead(userId: string, leadId: string, now: Date = new Date()): Promise<void> {
  const open = await prisma.salesLead.count({ where: { claimedById: userId, status: { in: OPEN_STATUSES } } });
  if (!canClaimMore(open)) throw new SalesError(`Elinde en fazla ${MAX_OPEN_LEADS} numara olabilir — önce birinin sonucunu bildir`);

  const res = await prisma.salesLead.updateMany({
    where: { id: leadId, status: "pool", claimedById: null },
    data: { status: "claimed", claimedById: userId, claimedAt: now },
  });
  if (res.count === 0) throw new SalesError("Bu numara artık havuzda değil — başkası aldı", 409);

  // Aynı anda iki istek sınırı aşarsa (yarış) sonradan geri al
  const after = await prisma.salesLead.count({ where: { claimedById: userId, status: { in: OPEN_STATUSES } } });
  if (after > MAX_OPEN_LEADS) {
    await prisma.salesLead.updateMany({
      where: { id: leadId, claimedById: userId, status: "claimed" },
      data: { status: "pool", claimedById: null, claimedAt: null },
    });
    throw new SalesError(`Elinde en fazla ${MAX_OPEN_LEADS} numara olabilir — önce birinin sonucunu bildir`);
  }
}

export interface OutcomeArgs {
  outcome: Outcome;
  note?: string;
  appointmentAt?: Date;
}

export async function reportOutcome(userId: string, leadId: string, args: OutcomeArgs, now: Date = new Date()): Promise<void> {
  const lead = await prisma.salesLead.findFirst({
    where: { id: leadId, claimedById: userId },
    select: { id: true, status: true, round: true, market: true, name: true, phone: true, email: true },
  });
  if (!lead) throw new SalesError("Bu numara sende değil", 404);

  const result = applyOutcome({ status: lead.status as LeadStatus, round: lead.round }, args, now);
  if (!result.ok) throw new SalesError(result.error);
  const { patch } = result;

  await prisma.$transaction(async (tx) => {
    // Durum + tur korumalı: aynı sonucu iki kez basmak ya da yarış sessizce geçmesin
    const upd = await tx.salesLead.updateMany({
      where: { id: lead.id, claimedById: userId, status: lead.status, round: lead.round },
      data: {
        status: patch.status,
        round: patch.round,
        appointmentAt: patch.appointmentAt,
        remindedAt: null,
        ...(patch.releaseClaim ? { claimedById: null, claimedAt: null } : {}),
      },
    });
    if (upd.count === 0) throw new SalesError("Numaranın durumu değişmiş — sayfayı yenile", 409);
    await tx.salesCallLog.create({ data: { leadId: lead.id, userId, outcome: args.outcome, note: args.note || null } });
  });

  // Yalnız "satıldı"ya GEÇİŞTE (zaten satılmış kayıt tekrar kaydedilince gitmez) — yalnız sahibe
  if (result.notifySale && lead.status !== "sold") {
    const [user, soldToday] = await Promise.all([
      prisma.user.findUnique({ where: { id: userId }, select: { email: true } }),
      prisma.salesCallLog.count({ where: { outcome: "sold", createdAt: { gte: istanbulDayStart(now) } } }),
    ]);
    await notifyOwnerSale({
      name: lead.name,
      phone: lead.phone,
      email: lead.email,
      marketLabel: MARKET_LABEL[lead.market as LeadMarket] ?? lead.market,
      sellerEmail: user?.email ?? null,
      soldToday,
    }).catch((err) => console.warn("[sales] satış bildirimi gönderilemedi:", err instanceof Error ? err.message : "hata"));
  }
}

export interface NewLeadArgs {
  name: string;
  phone: string; // normalize edilmiş
  email?: string;
  market: LeadMarket;
  note?: string;
}

export async function createLead(args: NewLeadArgs): Promise<{ id: string }> {
  const phone = normalizePhone(args.phone);
  if (!phone) throw new SalesError("Telefon 10-15 haneli olmalı");
  const exists = await prisma.salesLead.findFirst({ where: { phone }, select: { id: true } });
  if (exists) throw new SalesError("Bu numara zaten kayıtlı", 409);
  const lead = await prisma.salesLead.create({
    data: {
      name: args.name,
      phone,
      email: args.email ?? null,
      source: "manual",
      market: args.market,
      customerNote: args.note || null,
    },
    select: { id: true },
  });
  return lead;
}

/** Kayıt (signup) numaralarının telefonu yoktur — üstlenen kişi öğrenince ekler. */
export async function setLeadPhone(userId: string, leadId: string, rawPhone: string): Promise<void> {
  const phone = normalizePhone(rawPhone);
  if (!phone) throw new SalesError("Telefon 10-15 haneli olmalı");
  const dupe = await prisma.salesLead.findFirst({ where: { phone, NOT: { id: leadId } }, select: { id: true } });
  if (dupe) throw new SalesError("Bu numara zaten kayıtlı", 409);
  const res = await prisma.salesLead.updateMany({
    where: { id: leadId, claimedById: userId, status: { in: OPEN_STATUSES } },
    data: { phone },
  });
  if (res.count === 0) throw new SalesError("Bu numara sende değil", 404);
}

/** Yalnız admin: üstlenilmiş numarayı havuza geri koyar (tur sayısı korunur). */
export async function releaseLead(leadId: string): Promise<void> {
  const res = await prisma.salesLead.updateMany({
    where: { id: leadId, status: { in: OPEN_STATUSES } },
    data: { status: "pool", claimedById: null, claimedAt: null, appointmentAt: null, remindedAt: null },
  });
  if (res.count === 0) throw new SalesError("Bu numara üstlenilmiş durumda değil", 404);
}
