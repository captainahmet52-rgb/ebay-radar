// GET /api/partner/coach — son 30 koç raporu + bugünün canlı özeti (yapay zeka çağrısı YOK)
import { NextResponse } from "next/server";
import { requirePartner } from "@/lib/partner/access";
import { buildDayStats, listCoachReports } from "@/lib/partner/coach";
import { istanbulDay } from "@/lib/kaptan/day";

export const GET = requirePartner(async (_req, { userId }) => {
  const [reports, today] = await Promise.all([listCoachReports(userId), buildDayStats(userId, istanbulDay())]);
  return NextResponse.json({ reports, today }, { headers: { "Cache-Control": "no-store" } });
});
