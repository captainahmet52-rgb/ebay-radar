// GET/PATCH /api/partner/settings — indirim, ödeme bilgisi, not defteri, bildirim tercihleri.
// Sözleşme: diğer partner sekmeleri (notlar, bildirimler) bu route'u kullanır.
import { NextResponse } from "next/server";
import { requirePartner } from "@/lib/partner/access";
import { failure, NO_STORE, zodMessage } from "@/lib/partner/http";
import { getPartnerSettings, SettingsPatchSchema, updatePartnerSettings } from "@/lib/partner/settings";

export const GET = requirePartner(async (_req, { userId }) => {
  try {
    return NextResponse.json(await getPartnerSettings(userId), { headers: NO_STORE });
  } catch (err) {
    return failure("partner settings GET", err);
  }
});

export const PATCH = requirePartner(async (req, { userId }) => {
  const parsed = SettingsPatchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 });
  try {
    return NextResponse.json({ ok: true, ...(await updatePartnerSettings(userId, parsed.data)) });
  } catch (err) {
    return failure("partner settings PATCH", err);
  }
});
