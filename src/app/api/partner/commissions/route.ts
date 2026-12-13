// GET /api/partner/commissions — komisyon geçmişi + bakiye.
import { NextResponse } from "next/server";
import { requirePartner } from "@/lib/partner/access";
import { getPartnerBalance } from "@/lib/partner/commission";
import { failure, NO_STORE } from "@/lib/partner/http";
import { listCommissions } from "@/lib/partner/lists";

export const GET = requirePartner(async (_req, { userId, partner }) => {
  try {
    const [commissions, balance] = await Promise.all([listCommissions(userId), getPartnerBalance(userId)]);
    return NextResponse.json({ commissions, balance, ratePct: partner.ratePct }, { headers: NO_STORE });
  } catch (err) {
    return failure("partner commissions", err);
  }
});
