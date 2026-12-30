import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";

// Mağaza seçici + Hesap Kalkanı özeti. Token alanları ASLA döndürülmez.
export const GET = requireAuth(async (_req, { userId }) => {
  try {
    const accounts = await prisma.ebayAccount.findMany({
      where: { userId },
      select: {
        id: true,
        ebayUserId: true,
        ebayUsername: true,
        marketplace: true,
        isActive: true,
        oauthScopeVersion: true,
        sellerLevel: true,
        shieldMode: true,
        healthCheckedAt: true,
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    return NextResponse.json({ data: accounts });
  } catch (err) {
    console.error("[health/accounts GET]", err);
    return NextResponse.json({ error: "Sunucu hatası" }, { status: 500 });
  }
});
