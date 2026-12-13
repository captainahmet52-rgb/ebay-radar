// GET /api/partner/customers — getirdiğin müşteriler (e-posta maskeli).
import { NextResponse } from "next/server";
import { requirePartner } from "@/lib/partner/access";
import { listPartnerCustomers } from "@/lib/partner/customers";
import { failure, NO_STORE } from "@/lib/partner/http";

export const GET = requirePartner(async (_req, { userId, partner }) => {
  try {
    const customers = await listPartnerCustomers(userId, partner.ratePct);
    return NextResponse.json({ customers }, { headers: NO_STORE });
  } catch (err) {
    return failure("partner customers", err);
  }
});
