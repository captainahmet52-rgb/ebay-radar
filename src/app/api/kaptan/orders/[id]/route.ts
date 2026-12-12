// POST /api/kaptan/orders/[id] — Kaptan işlemleri:
//   claim            → "Ben veriyorum": siparişi bu Kaptan'a kilitler (adres + form açılır)
//   release          → "Vazgeç": kilidi açar (yalnız kilitleyen Kaptan ya da admin)
//   placed           → siparişi şirket hesabıyla elle verdi (Amazon no + ödeme sayfası toplamı;
//                      toplam beklenenin 2 katını aşarsa confirmHigh ile onay istenir)
//   retry            → bot tekrar denesin
//   check_placed     → "kontrol gerekli" sipariş Amazon'da verilmiş (no ile; ücreti hiç çekilmemişse toplam da)
//   check_not_placed → "kontrol gerekli" sipariş verilmemiş → iade, elle verilecek
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireKaptan } from "@/lib/kaptan/access";
import { claimForOperator, KaptanError, operatorPlaceOrder, releaseOperatorClaim, resolveBotCheck, retryWithBot } from "@/lib/kaptan/orders";

const AMZ_ID = z.string().trim().regex(/^\d{3}-\d{7}-\d{7}$/, "Amazon sipariş no biçimi: 123-1234567-1234567");
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("claim") }),
  z.object({ action: z.literal("release") }),
  z.object({ action: z.literal("placed"), amazonOrderId: AMZ_ID, totalLocal: z.number().positive().max(100000), confirmHigh: z.boolean().optional() }),
  z.object({ action: z.literal("retry") }),
  z.object({ action: z.literal("check_placed"), amazonOrderId: AMZ_ID, totalLocal: z.number().positive().max(100000).optional() }),
  z.object({ action: z.literal("check_not_placed") }),
]);

export const POST = requireKaptan(async (req, { userId, role, params }) => {
  const { id } = await params;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Geçersiz istek" }, { status: 400 });
  }
  const body = parsed.data;
  try {
    switch (body.action) {
      case "claim":
        await claimForOperator(id, userId);
        return NextResponse.json({ ok: true });
      case "release":
        await releaseOperatorClaim(id, userId, role === "admin");
        return NextResponse.json({ ok: true });
      case "placed": {
        const r = await operatorPlaceOrder(id, userId, body.amazonOrderId, body.totalLocal, body.confirmHigh === true);
        return NextResponse.json({ ok: true, charged: r.chargedUsd !== null });
      }
      case "retry":
        await retryWithBot(id);
        return NextResponse.json({ ok: true });
      case "check_placed":
        await resolveBotCheck(id, true, body.amazonOrderId, body.totalLocal);
        return NextResponse.json({ ok: true });
      case "check_not_placed":
        await resolveBotCheck(id, false);
        return NextResponse.json({ ok: true });
    }
  } catch (err) {
    if (err instanceof KaptanError) return NextResponse.json({ error: err.message, ...(err.code ? { code: err.code } : {}) }, { status: err.status });
    console.error("[kaptan/orders]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "İşlem yapılamadı" }, { status: 500 });
  }
});
