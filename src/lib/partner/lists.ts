// Partner liste görünümleri (komisyonlar, çekimler). Müşteri e-postası her zaman maskeli.

import { prisma } from "@/lib/prisma";
import { maskEmail } from "@/lib/partner/mask";
import { num, round2 } from "@/lib/partner/money";

export const LIST_LIMIT = 200;
export const RECENT_LIMIT = 5;

export interface CommissionView {
  id: string;
  customer: string;
  storeLabel: string | null;
  plan: string | null;
  kind: string;
  paymentUsd: number;
  ratePct: number;
  commissionUsd: number;
  status: string;
  inPayout: boolean;
  createdAt: string;
}

export interface PayoutView {
  id: string;
  amountUsd: number;
  payoutInfo: string;
  note: string | null;
  status: string;
  adminNote: string | null;
  requestedAt: string;
  decidedAt: string | null;
}

export async function maskedEmailMap(userIds: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(userIds)];
  if (unique.length === 0) return new Map();
  const users = await prisma.user.findMany({ where: { id: { in: unique } }, select: { id: true, email: true } });
  return new Map(users.map((u) => [u.id, maskEmail(u.email)]));
}

export async function listCommissions(partnerId: string, take: number = LIST_LIMIT): Promise<CommissionView[]> {
  const rows = await prisma.partnerCommission.findMany({
    where: { partnerId },
    orderBy: { createdAt: "desc" },
    take,
  });
  const emails = await maskedEmailMap(rows.map((r) => r.customerId));
  return rows.map((r) => ({
    id: r.id,
    customer: emails.get(r.customerId) ?? "—",
    storeLabel: r.storeLabel,
    plan: r.plan,
    kind: r.kind,
    paymentUsd: round2(num(r.paymentUsd)),
    ratePct: r.ratePct,
    commissionUsd: round2(num(r.commissionUsd)),
    status: r.status,
    inPayout: Boolean(r.payoutId),
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function listPayouts(partnerId: string, take: number = LIST_LIMIT): Promise<PayoutView[]> {
  const rows = await prisma.partnerPayout.findMany({
    where: { partnerId },
    orderBy: { requestedAt: "desc" },
    take,
  });
  return rows.map((p) => ({
    id: p.id,
    amountUsd: round2(num(p.amountUsd)),
    payoutInfo: p.payoutInfo,
    note: p.note,
    status: p.status,
    adminNote: p.adminNote,
    requestedAt: p.requestedAt.toISOString(),
    decidedAt: p.decidedAt?.toISOString() ?? null,
  }));
}
