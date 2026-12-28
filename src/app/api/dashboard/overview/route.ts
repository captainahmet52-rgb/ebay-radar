import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/api-helpers";
import { loadHomeOverview } from "@/lib/home-overview";
import { OVERVIEW_PERIODS } from "@/lib/home-overview-types";

const periodSchema = z.enum(OVERVIEW_PERIODS);

export const GET = requireAuth(async (req, { userId }) => {
  const period = periodSchema.safeParse(new URL(req.url).searchParams.get("period") ?? "month");
  if (!period.success) return NextResponse.json({ error: "Geçersiz dönem" }, { status: 400 });
  try {
    return NextResponse.json(await loadHomeOverview(userId, period.data));
  } catch (err) {
    console.error("[dashboard/overview GET]", err);
    return NextResponse.json({ error: "Sunucu hatası" }, { status: 500 });
  }
});
