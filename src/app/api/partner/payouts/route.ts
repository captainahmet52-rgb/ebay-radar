// GET/POST /api/partner/payouts — çekim talepleri. POST = yeni talep (kurallar payout.ts'te).
import { NextResponse } from "next/server";
import { z } from "zod";
import { requirePartner } from "@/lib/partner/access";
import { PAYOUT_MIN_USD, PAYOUT_SPACING_DAYS, requestPayout } from "@/lib/partner/commission";
import { failure, NO_STORE, zodMessage } from "@/lib/partner/http";
import { listPayouts } from "@/lib/partner/lists";

const RequestSchema = z.object({ note: z.string().trim().max(300, "Not en fazla 300 karakter").optional() });

export const GET = requirePartner(async (_req, { userId }) => {
  try {
    const payouts = await listPayouts(userId);
    return NextResponse.json({ payouts, minUsd: PAYOUT_MIN_USD, spacingDays: PAYOUT_SPACING_DAYS }, { headers: NO_STORE });
  } catch (err) {
    return failure("partner payouts GET", err);
  }
});

export const POST = requirePartner(async (req, { userId }) => {
  const parsed = RequestSchema.safeParse((await req.json().catch(() => ({}))) ?? {});
  if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 });
  try {
    const payout = await requestPayout(userId, parsed.data.note);
    return NextResponse.json({ ok: true, payout });
  } catch (err) {
    return failure("partner payouts POST", err);
  }
});
