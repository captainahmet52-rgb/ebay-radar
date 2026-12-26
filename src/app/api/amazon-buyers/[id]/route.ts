// PATCH/DELETE /api/amazon-buyers/[id] — ad değiştir / sil (siparişlerdeki alan boşalır).
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { BuyerName } from "@/lib/orders/amazon-buyer";

const notFound = () => NextResponse.json({ error: "Amazon hesabı bulunamadı" }, { status: 404 });

export const PATCH = requireAuth(async (req, { userId, params }) => {
  const { id } = await params;
  const parsed = z.object({ name: BuyerName }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Hesap adı 1-60 karakter olmalı" }, { status: 400 });
  const res = await prisma.amazonBuyer.updateMany({ where: { id, userId }, data: { name: parsed.data.name } });
  return res.count > 0 ? NextResponse.json({ data: { id, name: parsed.data.name } }) : notFound();
});

export const DELETE = requireAuth(async (_req, { userId, params }) => {
  const { id } = await params;
  const res = await prisma.amazonBuyer.deleteMany({ where: { id, userId } });
  return res.count > 0 ? NextResponse.json({ data: { id } }) : notFound();
});
