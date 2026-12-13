// Partner Paneli erişimi: admin onaylı affiliate (User.isAffiliate) ya da ADMIN_EMAIL.
// Bayrak DB'den okunur — oturum giriş anında donduğu için admin sonradan açınca hemen geçerli olsun.

import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

/** Yeni partnere admin oran girmezse verilen komisyon (2026-12-13 kararı: %15). */
export const PARTNER_DEFAULT_RATE_PCT = 15;

export interface PartnerInfo {
  userId: string;
  isAdmin: boolean;
  ratePct: number;
}

function isAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return (process.env.ADMIN_EMAIL ?? "").split(",").map((e) => e.trim()).filter(Boolean).includes(email);
}

/** Partner değilse null. Admin her zaman girebilir (oranı kendi kaydındaki değer). */
export async function partnerOf(userId: string): Promise<PartnerInfo | null> {
  const u = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, role: true, isAffiliate: true, commissionRatePct: true },
  });
  if (!u) return null;
  const isAdmin = u.role === "admin" || isAdminEmail(u.email);
  if (!u.isAffiliate && !isAdmin) return null;
  const ratePct = u.commissionRatePct > 0 ? u.commissionRatePct : PARTNER_DEFAULT_RATE_PCT;
  return { userId, isAdmin, ratePct };
}

export interface PartnerContext {
  userId: string;
  partner: PartnerInfo;
  params: Promise<Record<string, string>>;
}

type Handler = (req: NextRequest, ctx: PartnerContext) => Promise<NextResponse>;

export function requirePartner(handler: Handler) {
  return async (req: NextRequest, routeCtx: { params: Promise<Record<string, string>> }): Promise<NextResponse> => {
    const session = await auth();
    if (!session?.user?.id) return NextResponse.json({ error: "Giriş gerekli" }, { status: 401 });
    const partner = await partnerOf(session.user.id);
    if (!partner) return NextResponse.json({ error: "Bu sayfa yalnız partnerler içindir" }, { status: 403 });
    return handler(req, { userId: session.user.id, partner, params: routeCtx.params });
  };
}
