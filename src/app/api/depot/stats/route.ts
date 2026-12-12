import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { getDepotSummary } from "@/lib/depot-stats";

const marketSchema = z.enum(["US", "UK", "DE", "AU"]);

/**
 * GET /api/depot/stats[?market=US] — "Depoda ne var" özeti (hazır ürün, fiyat/talep dağılımı).
 * aggregate sorgusu ~10 dk önbellekli; satır döndürmez.
 */
export const GET = requireAuth(async (req, { userId }) => {
  try {
    const raw = new URL(req.url).searchParams.get("market");
    let market: z.infer<typeof marketSchema>;
    if (raw !== null) {
      const parsed = marketSchema.safeParse(raw.toUpperCase());
      if (!parsed.success) return NextResponse.json({ error: "Geçersiz pazar" }, { status: 400 });
      market = parsed.data;
    } else {
      const user = await prisma.user.findUnique({ where: { id: userId }, select: { uploadSourceMarket: true } });
      const own = marketSchema.safeParse(user?.uploadSourceMarket);
      market = own.success ? own.data : "US";
    }
    return NextResponse.json({ data: await getDepotSummary(market) });
  } catch (err) {
    console.error("[depot/stats GET]", err);
    return NextResponse.json({ error: "Sunucu hatası" }, { status: 500 });
  }
});
