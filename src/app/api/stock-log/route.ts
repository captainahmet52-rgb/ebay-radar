// GET /api/stock-log?filter=all|price|out|back&cursor=<id> — stok & fiyat olayları (50'şer) + sayaçlar.
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/api-helpers";
import { listEventsPage, getStockLogCounters } from "@/lib/listing-events";

const Query = z.object({
  filter: z.enum(["all", "price", "out", "back"]).default("all"),
  cursor: z.string().min(1).max(64).optional(),
});

export const GET = requireAuth(async (req, { userId }) => {
  const parsed = Query.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!parsed.success) return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });
  const { filter, cursor } = parsed.data;
  try {
    // Sayaçlar yalnız ilk sayfada hesaplanır (cursor'lı "daha fazla" istekleri ucuz kalsın)
    const [page, counters] = await Promise.all([
      listEventsPage(userId, filter, cursor ?? null),
      cursor ? Promise.resolve(null) : getStockLogCounters(userId),
    ]);
    return NextResponse.json({ data: page.items, meta: { nextCursor: page.nextCursor, counters } });
  } catch (err) {
    console.error("[stock-log GET]", err);
    return NextResponse.json({ error: "Sunucu hatası" }, { status: 500 });
  }
});
