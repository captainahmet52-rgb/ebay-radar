import { prisma } from "@/lib/prisma";
import { ensureReferralCode, REFERRAL_REWARD_DAYS } from "@/lib/referral";

export async function createRegisteredUser({
  email,
  passwordHash,
  referralCode,
  googleId,
}: {
  email: string;
  passwordHash: string;
  referralCode?: string | null;
  googleId?: string;
}) {
  const normalizedEmail = email.toLowerCase().trim();
  const normalizedReferralCode = referralCode?.trim().toUpperCase();
  const referrer = normalizedReferralCode
    ? await prisma.user.findUnique({ where: { referralCode: normalizedReferralCode }, select: { id: true } })
    : null;

  const user = await prisma.user.create({
    data: {
      email: normalizedEmail,
      passwordHash,
      plan: "free",
      ...(referrer ? { referredById: referrer.id, referralRewardDays: REFERRAL_REWARD_DAYS } : {}),
      ...(googleId ? { accounts: { create: { type: "oidc", provider: "google", providerAccountId: googleId } } } : {}),
    },
    select: { id: true, email: true, plan: true, createdAt: true },
  });

  await ensureReferralCode(user.id);
  if (referrer) {
    await prisma.user.update({ where: { id: referrer.id }, data: { referralRewardDays: { increment: REFERRAL_REWARD_DAYS } } });
  }
  return user;
}
