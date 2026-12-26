// GET/POST /api/amazon-buyers — satıcının sipariş verdiği Amazon hesapları.
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { BuyerName, MAX_AMAZON_BUYERS } from "@/lib/orders/amazon-buyer";

export const GET = requireAuth(async (_req, { userId }) => {
  const rows = await prisma.amazonBuyer.findMany({
    where: { userId },
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true, deviceKey: true },
  });
  return NextResponse.json({ data: rows.map((r) => ({ id: r.id, name: r.name, auto: r.deviceKey !== null })) });
});

export const POST = requireAuth(async (req, { userId }) => {
  const parsed = z.object({ name: BuyerName }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Hesap adı 1-60 karakter olmalı" }, { status: 400 });
  if ((await prisma.amazonBuyer.count({ where: { userId } })) >= MAX_AMAZON_BUYERS) {
    return NextResponse.json({ error: `En fazla ${MAX_AMAZON_BUYERS} Amazon hesabı eklenebilir` }, { status: 400 });
  }
  const row = await prisma.amazonBuyer.create({ data: { userId, name: parsed.data.name }, select: { id: true, name: true } });
  return NextResponse.json({ data: { ...row, auto: false } }, { status: 201 });
});
