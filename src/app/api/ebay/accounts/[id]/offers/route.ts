// PATCH /api/ebay/accounts/:id/offers {autoOfferEnabled} — ilgilenen alıcıya otomatik teklifi aç/kapat.
// Sahiplik where'de (IDOR yok).
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";

const bodySchema = z.object({ autoOfferEnabled: z.boolean() });

export const PATCH = requireAuth(async (req, { userId, params }) => {
  try {
    const { id } = await params;
    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });
    const { count } = await prisma.ebayAccount.updateMany({ where: { id, userId }, data: parsed.data });
    if (count === 0) return NextResponse.json({ error: "eBay hesabı bulunamadı veya erişim yetkiniz yok" }, { status: 404 });
    return NextResponse.json({ ok: true, ...parsed.data });
  } catch (err) {
    console.error("[ebay/accounts/:id/offers PATCH]", err);
    return NextResponse.json({ error: "Sunucu hatası" }, { status: 500 });
  }
});
