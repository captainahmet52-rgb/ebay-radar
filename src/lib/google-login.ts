import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { createRegisteredUser } from "@/lib/register-user";

export const REFERRAL_COOKIE = "lean_ref";

export function isGoogleLoginEnabled() {
  return Boolean(process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET);
}

export async function resolveGoogleLogin({ googleId, email, emailVerified, referralCode }: {
  googleId?: string | null;
  email?: string | null;
  emailVerified?: boolean | null;
  referralCode?: string | null;
}): Promise<true | string> {
  if (!googleId || !email || emailVerified !== true) return "/login?hata=google-eposta";
  try {
    const account = await prisma.account.findUnique({ where: { provider_providerAccountId: { provider: "google", providerAccountId: googleId } }, select: { userId: true } });
    if (account) return true;
    const existing = await prisma.user.findUnique({ where: { email: email.toLowerCase().trim() }, select: { id: true } });
    if (existing) return "/login?hata=google-kayitli";
    const passwordHash = await bcrypt.hash(randomBytes(32).toString("hex"), 12);
    await createRegisteredUser({ email, passwordHash, referralCode, googleId });
    return true;
  } catch (error) {
    if ((error as { code?: string })?.code === "P2002") {
      const account = await prisma.account.findUnique({ where: { provider_providerAccountId: { provider: "google", providerAccountId: googleId } }, select: { userId: true } });
      return account ? true : "/login?hata=google-kayitli";
    }
    console.error("[google-login] hata:", error instanceof Error ? error.message : "bilinmeyen");
    return "/login?hata=google";
  }
}
