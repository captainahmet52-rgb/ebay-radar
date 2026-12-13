// GET /api/partner/sales — bugünkü kutular, elimdeki numaralar (tam telefon; yalnız üstlenene), son görüşmeler.
// Kaptan satış kütüphanesi aynen kullanılır (sales.ts / sales-stats.ts).
import { NextResponse } from "next/server";
import { requirePartner } from "@/lib/partner/access";
import { listHistory, listMine } from "@/lib/kaptan/sales";
import { getTodayTiles } from "@/lib/kaptan/sales-stats";

export const GET = requirePartner(async (_req, { userId }) => {
  const [today, mine, history] = await Promise.all([getTodayTiles(userId), listMine(userId), listHistory(userId, 0)]);
  return NextResponse.json({ today, mine, history }, { headers: { "Cache-Control": "no-store" } });
});
