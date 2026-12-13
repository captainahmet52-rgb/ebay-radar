import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isOnTrial, trialDaysLeft } from "@/lib/plans";
import { summarizePaidStores } from "@/lib/store-access";

export async function GET() {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { trialEndsAt: true, plan: true, lemonSqueezySubscriptionId: true },
  });

  if (!user) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  // Admin aktivasyonu / paket alımı mağaza (EbayAccount) seviyesinde tutulur.
  const stores = await prisma.ebayAccount.findMany({
    where: { userId: session.user.id, paidUntil: { not: null } },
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
}
