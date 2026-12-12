// Kaptan Paneli → Günün raporu (gün = İstanbul "YYYY-MM-DD", her zaman sunucu saatiyle BUGÜN)
//   GET            → bugünün raporu (kayıt yoksa varsayılanlar)
//   GET ?week=this|last → Pzt-Paz satırları + toplamlar
//   PUT            → otomatik kayıt (yalnız gelen alanlar)
//   POST           → raporu gönder (submittedAt) + sahibe kısa özet
import { NextResponse } from "next/server";
import { requireKaptan } from "@/lib/kaptan/access";
import { istanbulDay } from "@/lib/kaptan/day";
import { getReport, getWeek, reportPatchSchema, saveReport, submitReport } from "@/lib/kaptan/report";
import { getSalesSummary } from "@/lib/kaptan/sales-stats";

export const GET = requireKaptan(async (req, { userId }) => {
  const now = new Date();
  const week = req.nextUrl.searchParams.get("week");
  if (week === "this" || week === "last") {
    let salesTarget: number | null = null;
    try {
      salesTarget = (await getSalesSummary(userId, now)).weekSalesTarget;
    } catch (err) {
      console.error("[kaptan/report] satış hedefi alınamadı:", err instanceof Error ? err.message : err);
    }
    return NextResponse.json({ week: await getWeek(userId, week, now, salesTarget) });
  }
  if (week !== null) return NextResponse.json({ error: "week: this ya da last olmalı" }, { status: 400 });
  return NextResponse.json({ report: await getReport(userId, istanbulDay(now)) });
});

async function parsePatch(req: Request) {
  const raw = await req.json().catch(() => null);
  if (raw !== null && (typeof raw !== "object" || Array.isArray(raw))) return null;
  const parsed = reportPatchSchema.safeParse(raw ?? {});
  return parsed.success ? parsed.data : null;
}

export const PUT = requireKaptan(async (req, { userId }) => {
  const patch = await parsePatch(req);
  if (!patch) return NextResponse.json({ error: "Geçersiz rapor bilgisi" }, { status: 400 });
  return NextResponse.json({ report: await saveReport(userId, istanbulDay(), patch) });
});

export const POST = requireKaptan(async (req, { userId }) => {
  const patch = await parsePatch(req);
  if (!patch) return NextResponse.json({ error: "Geçersiz rapor bilgisi" }, { status: 400 });
  return NextResponse.json({ report: await submitReport(userId, istanbulDay(), patch) });
});
