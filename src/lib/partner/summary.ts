// Partner Özet sayfası verisi: bakiye, link, müşteri sayıları, kazanç dökümü, uyarılar.

import { prisma } from "@/lib/prisma";
import { ensureReferralCode } from "@/lib/referral";
import { SITE } from "@/lib/site";
import { getPartnerBalance, type PartnerBalance } from "@/lib/partner/commission";
import { listCommissions, listPayouts, maskedEmailMap, RECENT_LIMIT, type CommissionView, type PayoutView } from "@/lib/partner/lists";
import { num, round2 } from "@/lib/partner/money";
import { storeName } from "@/lib/store-name";

const OVERDUE_WINDOW_DAYS = 14;
const ALERT_LIMIT = 20;
const DAY_MS = 24 * 3600_000;

export interface PartnerAlerts {
  overdue: { customer: string; storeLabel: string; paidUntil: string; daysLate: number }[];
  noStore: { customer: string; joinedAt: string }[];
}

export interface PartnerSummary {
  ratePct: number;
  balance: PartnerBalance;
  link: string;
  code: string;
  discountPct: number;
  activeCustomers: number;
  totalCustomers: number;
  breakdown: { firstUsd: number; renewalUsd: number };
  recentPayouts: PayoutView[];
  recentCommissions: CommissionView[];
  alerts: PartnerAlerts;
}

async function loadAlerts(partnerId: string, now: Date): Promise<PartnerAlerts> {
  const since = new Date(now.getTime() - OVERDUE_WINDOW_DAYS * DAY_MS);
  const [expired, fresh] = await Promise.all([
    prisma.ebayAccount.findMany({
      where: { user: { referredById: partnerId }, paidUntil: { lt: now, gte: since } },
      orderBy: { paidUntil: "desc" },
      take: ALERT_LIMIT,
      select: { userId: true, ebayUserId: true, ebayUsername: true, paidUntil: true },
    }),
    prisma.user.findMany({
      where: { referredById: partnerId, ebayAccounts: { none: {} } },
      orderBy: { createdAt: "desc" },
      take: ALERT_LIMIT,
      select: { id: true, email: true, createdAt: true },
    }),
  ]);
  const emails = await maskedEmailMap([...expired.map((e) => e.userId), ...fresh.map((f) => f.id)]);
  return {
    overdue: expired.map((e) => ({
      customer: emails.get(e.userId) ?? "—",
      storeLabel: storeName(e),
      paidUntil: e.paidUntil!.toISOString(),
      daysLate: Math.max(1, Math.floor((now.getTime() - e.paidUntil!.getTime()) / DAY_MS)),
    })),
    noStore: fresh.map((f) => ({ customer: emails.get(f.id) ?? "—", joinedAt: f.createdAt.toISOString() })),
  };
}

async function sumByKind(partnerId: string, kind: string): Promise<number> {
  const r = await prisma.partnerCommission.aggregate({
    where: { partnerId, kind, status: { in: ["earned", "paid"] } },
    _sum: { commissionUsd: true },
  });
  return round2(num(r._sum?.commissionUsd));
}

export async function buildPartnerSummary(partnerId: string, ratePct: number, now: Date = new Date()): Promise<PartnerSummary> {
  const code = await ensureReferralCode(partnerId);
  const [me, balance, totalCustomers, activeCustomers, firstUsd, renewalUsd, recentPayouts, recentCommissions, alerts] = await Promise.all([
    prisma.user.findUnique({ where: { id: partnerId }, select: { partnerDiscountPct: true } }),
    getPartnerBalance(partnerId, now),
    prisma.user.count({ where: { referredById: partnerId } }),
    prisma.user.count({ where: { referredById: partnerId, ebayAccounts: { some: { paidUntil: { gt: now } } } } }),
    sumByKind(partnerId, "first"),
    sumByKind(partnerId, "renewal"),
    listPayouts(partnerId, RECENT_LIMIT),
    listCommissions(partnerId, RECENT_LIMIT),
    loadAlerts(partnerId, now),
  ]);
  return {
    ratePct,
    balance,
    link: `${SITE.url}/register?ref=${code}`,
    code,
    discountPct: me?.partnerDiscountPct ?? 0,
    activeCustomers,
    totalCustomers,
    breakdown: { firstUsd, renewalUsd },
    recentPayouts,
    recentCommissions,
    alerts,
  };
}
