import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { ownAddressSchema } from "@/lib/ebay/own-address";
import { ensureOwnLocation } from "@/lib/ebay/policy-setup";

export const PUT = requireAuth(async (req, { userId, params }) => {
  const { id } = await params;
  const account = await prisma.ebayAccount.findFirst({ where: { id, userId }, select: { id: true, marketplace: true, needsReauth: true } });
  if (!account) return NextResponse.json({ error: "eBay hesabı bulunamadı veya erişim yetkiniz yok" }, { status: 404 });
  if (account.needsReauth) return NextResponse.json({ error: "Mağaza bağlantısını yenile" }, { status: 409 });
  let body: unknown;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 }); }
  let address;
  try { address = ownAddressSchema(account.marketplace).parse(body); } catch { return NextResponse.json({ error: "Adres bilgilerini kontrol et" }, { status: 400 }); }
  try {
    const key = await ensureOwnLocation(id, address);
    await prisma.ebayAccount.update({ where: { id }, data: { ownAddress: { ...address }, merchantLocationKeyOwn: key, shipFromMode: "own" } });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.warn("[ebay/own-address PUT] Konum kurulamadı", err instanceof Error ? err.name : typeof err);
    return NextResponse.json({ error: "Adres eBay'e kaydedilemedi. Bilgileri kontrol edip yeniden dene." }, { status: 502 });
  }
});
