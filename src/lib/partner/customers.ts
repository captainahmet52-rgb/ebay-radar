// Partnerin getirdiği müşteriler: durum, mağazalar, ödeme/kazanç toplamları.

import { prisma } from "@/lib/prisma";
import { getPlan } from "@/lib/plans";
import { ADMIN_COMP_UNTIL } from "@/lib/store-access";
import { maskEmail } from "@/lib/partner/mask";
import { computeCommissionUsd, num, round2 } from "@/lib/partner/money";
import { LIST_LIMIT } from "@/lib/partner/lists";

export type CustomerStatus = "Ödüyor" | "Süresi doldu" | "Denemede" | "Henüz ödemedi";

export interface StoreDates {
  paidUntil: Date | null;
  trialEndsAt: Date | null;
}

/** Müşterinin durumu: tüm mağazalarına bakılır (ödüyor > süresi doldu > denemede > ödemedi). */
export function customerStatus(stores: StoreDates[], now: Date): CustomerStatus {
  const t = now.getTime();
  if (stores.some((s) => s.paidUntil && s.paidUntil.getTime() > t)) return "Ödüyor";
  if (stores.some((s) => s.paidUntil)) return "Süresi doldu";
  if (stores.some((s) => s.trialEndsAt && s.trialEndsAt.getTime() > t)) return "Denemede";
  return "Henüz ödemedi";
}

export interface CustomerStoreView {
  ebayUserId: string;
  ebayUsername: string | null;
  plan: string;
  isActive: boolean;
  paidUntil: string | null;
  trialEndsAt: string | null;
  activatedAt: string | null;
}

export interface CustomerView {
  id: string;
  email: string;
  joinedAt: string;
  status: CustomerStatus;
  stores: CustomerStoreView[];
  paidUsd: number;
  earnedUsd: number;
  nextRenewalAt: string | null;
  expectedCommissionUsd: number;
}

interface StoreRow {
  ebayUserId: string;
  ebayUsername: string | null;
  plan: string;
  isActive: boolean;
  paidUntil: Date | null;
  trialEndsAt: Date | null;
  activatedAt: Date | null;
}

const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);

/** En yakın gelecek yenileme (süresiz hediye hariç) + beklenen komisyon. */
function nextRenewal(stores: StoreRow[], ratePct: number, now: Date): { at: string | null; expected: number } {
  const upcoming = stores
    .filter((s) => s.paidUntil && s.paidUntil.getTime() > now.getTime() && s.paidUntil.getTime() < ADMIN_COMP_UNTIL.getTime())
    .sort((a, b) => a.paidUntil!.getTime() - b.paidUntil!.getTime())[0];
  if (!upcoming) return { at: null, expected: 0 };
  const price = getPlan(upcoming.plan)?.priceMonthly ?? 0;
  return { at: upcoming.paidUntil!.toISOString(), expected: computeCommissionUsd(price, ratePct) };
}

export async function listPartnerCustomers(partnerId: string, ratePct: number, now: Date = new Date()): Promise<CustomerView[]> {
  const users = await prisma.user.findMany({
    where: { referredById: partnerId },
    orderBy: { createdAt: "desc" },
    take: LIST_LIMIT,
    select: {
      id: true,
      email: true,
      createdAt: true,
      ebayAccounts: {
        select: { ebayUserId: true, ebayUsername: true, plan: true, isActive: true, paidUntil: true, trialEndsAt: true, activatedAt: true },
      },
    },
  });
  const totals = users.length
    ? await prisma.partnerCommission.groupBy({
        by: ["customerId"],
        where: { partnerId, customerId: { in: users.map((u) => u.id) }, status: { not: "void" } },
        _sum: { paymentUsd: true, commissionUsd: true },
      })
    : [];
  const byCustomer = new Map(totals.map((t) => [t.customerId, t._sum]));

  return users.map((u) => {
    const sums = byCustomer.get(u.id);
    const renewal = nextRenewal(u.ebayAccounts, ratePct, now);
    return {
      id: u.id,
      email: maskEmail(u.email),
      joinedAt: u.createdAt.toISOString(),
      status: customerStatus(u.ebayAccounts, now),
      stores: u.ebayAccounts.map((s) => ({
        ebayUserId: s.ebayUserId,
        ebayUsername: s.ebayUsername,
        plan: s.plan,
        isActive: s.isActive,
        paidUntil: iso(s.paidUntil),
        trialEndsAt: iso(s.trialEndsAt),
        activatedAt: iso(s.activatedAt),
      })),
      paidUsd: round2(num(sums?.paymentUsd)),
      earnedUsd: round2(num(sums?.commissionUsd)),
      nextRenewalAt: renewal.at,
      expectedCommissionUsd: renewal.expected,
    };
  });
}
