// PATCH /api/admin/stores/:id/depot-source — ADMIN: mağazanın depo kaynağını seçer (prime | normal | mixed).
// Müşteri tarafı bu alanı yazamaz; oto-yükleme (fetchStoreCandidates) bu değere göre aday seçer.
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { DEPOT_SOURCES } from "@/lib/ebay/upload-candidates";

const bodySchema = z.object({ depotSource: z.enum(DEPOT_SOURCES) });

export const PATCH = requireAdmin(async (req, { params }) => {
  const { id } = await params;
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Geçersiz depo kaynağı" }, { status: 400 });

  const account = await prisma.ebayAccount.findUnique({ where: { id }, select: { id: true } });
  if (!account) return NextResponse.json({ error: "Mağaza bulunamadı" }, { status: 404 });

  await prisma.ebayAccount.update({ where: { id }, data: { depotSource: parsed.data.depotSource } });
  return NextResponse.json({ ok: true, depotSource: parsed.data.depotSource });
});
