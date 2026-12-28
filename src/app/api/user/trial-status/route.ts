import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { isOnTrial, trialDaysLeft } from "@/lib/plans";
import { summarizePaidStores } from "@/lib/store-access";

export const GET = requireAuth(async (_req, { userId }) => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { trialEndsAt: true, plan: true, lemonSqueezySubscriptionId: true },
  });

  if (!user) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  // Admin aktivasyonu / paket alımı mağaza (EbayAccount) seviyesinde tutulur.
  const stores = await prisma.ebayAccount.findMany({
    where: { userId, paidUntil: { not: null } },
    select: { paidUntil: true, plan: true },
    take: 100,
  });
  const paid = summarizePaidStores(stores);

  const onTrial = isOnTrial(user.trialEndsAt);
  const daysLeft = trialDaysLeft(user.trialEndsAt);
  const hasSubscription = !!user.lemonSqueezySubscriptionId || paid.hasPaidStore;
  const trialStarted = !!user.trialEndsAt;
  const trialExpired = trialStarted && !onTrial;

  return NextResponse.json({
    trialEndsAt: user.trialEndsAt,
    onTrial,
    daysLeft,
    hasSubscription,
    trialStarted,
    trialExpired,
    plan: user.plan,
    activeStore: paid.hasPaidStore
      ? { plan: paid.plan, paidUntil: paid.paidUntil, isComp: paid.isComp }
      : null,
  });
});
