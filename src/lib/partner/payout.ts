// Partner çekim talebi: kurallar + admin kararı. Para elle (banka havalesi) ödenir.
//  - en az $50, aynı anda tek açık talep, son (reddedilmeyen) taleptan 14 gün sonra yeni talep
//  - talep anında bakiye (earned, payoutId yok) talebe bağlanır; reddedilirse serbest kalır

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { num, round2 } from "@/lib/partner/money";
import { notifyPartner } from "@/lib/partner/notify";
import { PartnerError } from "@/lib/partner/errors";

export const PAYOUT_MIN_USD = 50;
export const PAYOUT_SPACING_DAYS = 14;
const DAY_MS = 24 * 3600_000;

export type PayoutDecision = "paid" | "rejected";

/** Saf kural kontrolü: talep açılabilir mi? Hata varsa Türkçe mesaj döner. */
export function checkPayoutRules(args: {
  payoutInfo: string | null | undefined;
  availableUsd: number;
  hasOpenRequest: boolean;
  lastRequestAt: Date | null;
  now: Date;
}): string | null {
  if (!args.payoutInfo?.trim()) return "Önce ödeme bilgilerini (IBAN ve ad soyad) kaydet";
  if (args.hasOpenRequest) return "Zaten bekleyen bir çekim talebin var";
  if (args.lastRequestAt) {
    const nextAt = args.lastRequestAt.getTime() + PAYOUT_SPACING_DAYS * DAY_MS;
    if (args.now.getTime() < nextAt) {
      const daysLeft = Math.ceil((nextAt - args.now.getTime()) / DAY_MS);
      return `Çekim talebi 2 haftada bir yapılabilir. ${daysLeft} gün sonra tekrar dene`;
    }
  }
  if (args.availableUsd < PAYOUT_MIN_USD) return `Çekim için en az $${PAYOUT_MIN_USD} çekilebilir bakiye gerekir`;
  return null;
}

export async function requestPayout(partnerId: string, note?: string, now: Date = new Date()): Promise<{ id: string; amountUsd: number }> {
  try {
    return await prisma.$transaction(
      async (tx) => {
        const user = await tx.user.findUnique({ where: { id: partnerId }, select: { partnerPayoutInfo: true } });
        const open = await tx.partnerPayout.findFirst({ where: { partnerId, status: "requested" }, select: { id: true } });
        const last = await tx.partnerPayout.findFirst({
          where: { partnerId, status: { not: "rejected" } },
          orderBy: { requestedAt: "desc" },
          select: { requestedAt: true },
        });
        const earned = await tx.partnerCommission.findMany({
          where: { partnerId, status: "earned", payoutId: null },
          select: { id: true, commissionUsd: true },
        });
        const availableUsd = round2(earned.reduce((s, c) => s + num(c.commissionUsd), 0));
        const problem = checkPayoutRules({
          payoutInfo: user?.partnerPayoutInfo,
          availableUsd,
          hasOpenRequest: Boolean(open),
          lastRequestAt: last?.requestedAt ?? null,
          now,
        });
        if (problem) throw new PartnerError(problem);

        const payout = await tx.partnerPayout.create({
          data: { partnerId, amountUsd: availableUsd, payoutInfo: user!.partnerPayoutInfo!.trim(), note: note?.trim() || null },
          select: { id: true },
        });
        const attached = await tx.partnerCommission.updateMany({
          where: { id: { in: earned.map((c) => c.id) }, status: "earned", payoutId: null },
          data: { payoutId: payout.id },
        });
        if (attached.count !== earned.length) throw new PartnerError("Bakiye değişti, tekrar dene", 409);
        return { id: payout.id, amountUsd: availableUsd };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2034") {
      throw new PartnerError("Aynı anda iki işlem oldu, tekrar dene", 409);
    }
    throw err;
  }
}

/** Admin kararı: paid → komisyonlar 'paid'; rejected → komisyonlar tekrar çekilebilir olur. */
export async function decidePayout(payoutId: string, decision: PayoutDecision, adminNote?: string, now: Date = new Date()): Promise<void> {
  const payout = await prisma.$transaction(async (tx) => {
    const p = await tx.partnerPayout.findUnique({ where: { id: payoutId }, select: { id: true, partnerId: true, amountUsd: true, status: true } });
    if (!p) throw new PartnerError("Çekim talebi bulunamadı", 404);
    if (p.status !== "requested") throw new PartnerError("Bu talebe zaten karar verilmiş", 409);
    await tx.partnerPayout.update({
      where: { id: payoutId },
      data: { status: decision, adminNote: adminNote?.trim() || null, decidedAt: now },
    });
    await tx.partnerCommission.updateMany({
      where: { payoutId },
      data: decision === "paid" ? { status: "paid" } : { payoutId: null },
    });
    return p;
  });

  const owner = await prisma.user.findUnique({ where: { id: payout.partnerId }, select: { partnerNotifyPrefs: true } });
  const amount = round2(num(payout.amountUsd)).toFixed(2);
  const text =
    decision === "paid"
      ? `✅ Çekim talebin ödendi: $${amount}. Banka hesabını kontrol et.`
      : `❌ Çekim talebin reddedildi ($${amount}). Bakiyen geri açıldı.${adminNote?.trim() ? ` Not: ${adminNote.trim()}` : ""}`;
  await notifyPartner(payout.partnerId, owner?.partnerNotifyPrefs, "payout", text);
}
