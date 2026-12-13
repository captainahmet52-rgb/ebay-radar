// GET /api/partner/summary — Özet sayfası verisi.
import { NextResponse } from "next/server";
import { requirePartner } from "@/lib/partner/access";
import { failure, NO_STORE } from "@/lib/partner/http";
import { buildPartnerSummary } from "@/lib/partner/summary";

export const GET = requirePartner(async (_req, { userId, partner }) => {
  try {
    return NextResponse.json(await buildPartnerSummary(userId, partner.ratePct), { headers: NO_STORE });
  } catch (err) {
    return failure("partner summary", err);
  }
});
