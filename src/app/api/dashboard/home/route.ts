import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-helpers";
import { loadDashboardHome } from "@/lib/dashboard-home";

export const GET = requireAuth(async (_req, { userId }) => {
  try {
    return NextResponse.json(await loadDashboardHome(userId));
  } catch (err) {
    console.error("[dashboard/home GET]", err);
    return NextResponse.json({ error: "Sunucu hatası" }, { status: 500 });
  }
});
