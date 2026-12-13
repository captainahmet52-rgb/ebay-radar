// Partner komisyonu: ödeme alınınca kayıt, bakiye hesabı, iptal. Çekim kuralları payout.ts'te.
// Ödeme sağlayıcısı YOK: admin mağazayı elle aktifleştirince (IBAN'dan ödeme) komisyon doğar.

import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getPlan } from "@/lib/plans";
import { PARTNER_DEFAULT_RATE_PCT } from "@/lib/partner/access";
import { computeCommissionUsd, istanbulMonthStart, num, round2 } from "@/lib/partner/money";
import { notifyPartner } from "@/lib/partner/notify";
import { PartnerError } from "@/lib/partner/errors";

export { computeCommissionUsd } from "@/lib/partner/money";
export { PartnerError } from "@/lib/partner/errors";
export { requestPayout, decidePayout, checkPayoutRules, PAYOUT_MIN_USD, PAYOUT_SPACING_DAYS } from "@/lib/partner/payout";

export type CommissionKind = "first" | "renewal";
const KIND_LABEL: Record<CommissionKind, string> = { first: "ilk ödeme", renewal: "yenileme" };
/** Aynı mağazaya bu süre içinde ikinci komisyon yazılmaz (admin çift tık freni). */
const DUPLICATE_WINDOW_MS = 5 * 60 * 1000;

/** Paket fiyatı × (gün/30) × (1 − indirim), kuruşa yuvarlı. Bilinmeyen paket = 0. */
export function defaultPaymentUsd(planId: string, durationDays: number, discountPct: number): number {
  const plan = getPlan(planId);
  if (!plan || !(durationDays > 0)) return 0;
  const discount = Math.min(Math.max(discountPct, 0), 100);
  const cents = Math.round(plan.priceMonthly * 100);
  return Math.round((cents * (durationDays / 30) * (100 - discount)) / 100) / 100;
}

function isAdminEmail(email: string): boolean {
  return (process.env.ADMIN_EMAIL ?? "").split(",").map((e) => e.trim()).filter(Boolean).includes(email);
}

export interface RecordPaymentInput {
  customerId: string;
  storeId: string;
  storeLabel: string;
  plan: string;
  paymentUsd: number;
  note?: string;
}

export interface RecordResult {
  created: boolean;
  reason?: "no_payment" | "no_referrer" | "not_partner" | "duplicate";
  commissionUsd?: number;
  kind?: CommissionKind;
}

export async function recordStorePaymentCommission(input: RecordPaymentInput): Promise<RecordResult> {
  const paymentUsd = round2(input.paymentUsd);
  if (!(paymentUsd > 0)) return { created: false, reason: "no_payment" };

  const customer = await prisma.user.findUnique({
    where: { id: input.customerId },
    select: {
      referredBy: {
        select: { id: true, email: true, role: true, isAffiliate: true, commissionRatePct: true, partnerNotifyPrefs: true },
      },
    },
  });
  const referrer = customer?.referredBy;
  if (!referrer) return { created: false, reason: "no_referrer" };
  const isPartner = referrer.isAffiliate || referrer.role === "admin" || isAdminEmail(referrer.email);
  if (!isPartner) return { created: false, reason: "not_partner" };

  // Çift tık freni: aynı mağaza için son birkaç dakikada yazılmış komisyon varsa
  // ikinci "Aktifleştir" tıklaması yeni bir ödeme sayılmaz.
  if (input.storeId) {
    const recent = await prisma.partnerCommission.count({
      where: {
        storeId: input.storeId,
        status: { not: "void" },
        createdAt: { gt: new Date(Date.now() - DUPLICATE_WINDOW_MS) },
      },
    });
    if (recent > 0) return { created: false, reason: "duplicate" };
  }

  const ratePct = referrer.commissionRatePct > 0 ? referrer.commissionRatePct : PARTNER_DEFAULT_RATE_PCT;
  const prior = await prisma.partnerCommission.count({
    where: { partnerId: referrer.id, customerId: input.customerId, status: { not: "void" } },
  });
  const kind: CommissionKind = prior === 0 ? "first" : "renewal";
  const commissionUsd = computeCommissionUsd(paymentUsd, ratePct);

  await prisma.partnerCommission.create({
    data: {
      partnerId: referrer.id,
      customerId: input.customerId,
      storeId: input.storeId,
      storeLabel: input.storeLabel,
      plan: input.plan,
      kind,
      paymentUsd,
      ratePct,
      commissionUsd,
      note: input.note ?? null,
    },
  });
  await notifyPartner(
    referrer.id,
    referrer.partnerNotifyPrefs,
    "commission",
    `💸 Yeni komisyon: $${commissionUsd.toFixed(2)} (müşteri mağazası ${input.storeLabel}, ${KIND_LABEL[kind]})`,
  );
  return { created: true, commissionUsd, kind };
}

export interface PartnerBalance {
  availableUsd: number;
  pendingUsd: number;
  paidTotalUsd: number;
  earnedThisMonthUsd: number;
  totalEarnedUsd: number;
}

async function sumCommissions(where: Prisma.PartnerCommissionWhereInput): Promise<number> {
  const r = await prisma.partnerCommission.aggregate({ where, _sum: { commissionUsd: true } });
  return round2(num(r._sum?.commissionUsd));
}

export async function getPartnerBalance(partnerId: string, now: Date = new Date()): Promise<PartnerBalance> {
  const counted = { in: ["earned", "paid"] };
  const [availableUsd, paidTotalUsd, earnedThisMonthUsd, totalEarnedUsd, pending] = await Promise.all([
    sumCommissions({ partnerId, status: "earned", payoutId: null }),
    sumCommissions({ partnerId, status: "paid" }),
    sumCommissions({ partnerId, status: counted, createdAt: { gte: istanbulMonthStart(now) } }),
    sumCommissions({ partnerId, status: counted }),
    prisma.partnerPayout.aggregate({ where: { partnerId, status: "requested" }, _sum: { amountUsd: true } }),
  ]);
  return { availableUsd, pendingUsd: round2(num(pending._sum?.amountUsd)), paidTotalUsd, earnedThisMonthUsd, totalEarnedUsd };
}

/** Admin: yalnız henüz çekim talebine bağlanmamış 'earned' komisyon iptal edilir. */
export async function voidCommission(id: string): Promise<void> {
  const r = await prisma.partnerCommission.updateMany({
    where: { id, status: "earned", payoutId: null },
    data: { status: "void" },
  });
  if (r.count === 0) throw new PartnerError("Bu komisyon iptal edilemez (ödenmiş, talebe bağlı ya da zaten iptal)", 409);
}
