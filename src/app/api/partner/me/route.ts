// GET /api/partner/me — menüde "Partner Paneli" linki görünsün mü? Yetki DB'den okunur.
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { partnerOf } from "@/lib/partner/access";
import { NO_STORE } from "@/lib/partner/http";

export async function GET(): Promise<NextResponse> {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ partner: false, ratePct: 0 }, { headers: NO_STORE });
  const partner = await partnerOf(session.user.id);
  return NextResponse.json({ partner: Boolean(partner), ratePct: partner?.ratePct ?? 0 }, { headers: NO_STORE });
}
