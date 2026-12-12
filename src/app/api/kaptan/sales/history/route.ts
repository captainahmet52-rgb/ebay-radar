// GET /api/kaptan/sales/history?page=0 — benim görüşme kayıtlarım (sayfa başı 50).
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireKaptan } from "@/lib/kaptan/access";
import { listHistory } from "@/lib/kaptan/sales";

const PageSchema = z.coerce.number().int().min(0).max(1000).default(0);

export const GET = requireKaptan(async (req, { userId }) => {
  const page = PageSchema.safeParse(req.nextUrl.searchParams.get("page") ?? undefined);
  if (!page.success) return NextResponse.json({ error: "Geçersiz sayfa" }, { status: 400 });
  return NextResponse.json(await listHistory(userId, page.data), { headers: { "Cache-Control": "no-store" } });
});
