// GET /api/scanner/rival-stores — Radar'ın okuyacağı rakip mağazalar (x-radar-key). Kullanıcı bilgisi dönmez.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { radarKeyOk } from "@/lib/scanner/requests";
import { RIVAL_MARKETPLACE } from "@/lib/rival-stores";

export const dynamic = "force-dynamic";
const MAX_SELLERS = 200;

export async function GET(req: NextRequest) {
  if (!radarKeyOk(req)) return NextResponse.json({ error: "Yetkisiz" }, { status: 401 });
  const rows = await prisma.userRivalStore.groupBy({
    by: ["sellerId"],
    where: { marketplace: RIVAL_MARKETPLACE, user: { ebayAccounts: { some: { isActive: true } } } },
    // Çok kullanıcının istediği önce, sonra eski olan; son anahtar sırayı kararlı tutar
    orderBy: [{ _count: { sellerId: "desc" } }, { _min: { createdAt: "asc" } }, { sellerId: "asc" }],
    take: MAX_SELLERS,
  });
  return NextResponse.json({ sellers: rows.map((r) => r.sellerId) });
}
