// GET /api/rival-stores/export — bulunan ürünler CSV.
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-helpers";
import { csvDay, toCsv } from "@/lib/csv";
import { rateLimit } from "@/lib/rate-limit";
import { canViewRivalProducts, findRivalProducts, RIVAL_ACCESS_ERROR, type RivalProduct } from "@/lib/rival-stores";

const PAGE = 1000;
// shortcut: en fazla 10.000 satır; daha büyük liste istenirse akışlı yanıta geç.
const MAX_ROWS = 10_000;

export const GET = requireAuth(async (_req, { userId }) => {
  const rl = rateLimit(`export-rival:${userId}`, 10, 5 * 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ error: "Çok fazla indirme — biraz bekle." }, { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } });
  }
  if (!(await canViewRivalProducts(userId))) return NextResponse.json({ error: RIVAL_ACCESS_ERROR }, { status: 403 });
  const items: RivalProduct[] = [];
  while (items.length < MAX_ROWS) {
    const page = await findRivalProducts(userId, items.length, PAGE);
    items.push(...page.items);
    if (page.items.length < PAGE) break;
  }
  const csv = toCsv(
    ["Başlık", "ASIN", "Görsel", "Amazon fiyatı ($)", "Rakip fiyatı ($)", "Satış adedi", "Son satış", "Tahmini kâr ($)", "Rakip", "Mağazanda yüklü"],
    items.map((p) => [
      p.title, p.asin, p.imageUrl, p.amazonPrice, p.competitorPrice, p.soldCount, p.lastSoldAt && csvDay(p.lastSoldAt),
      p.projectedProfit, p.sellers.join(", "), p.uploaded ? "Evet" : "Hayır",
    ])
  );
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="rakip-urunler.csv"',
      "Cache-Control": "no-store",
    },
  });
});
