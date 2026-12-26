import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";

export const DELETE = requireAuth(async (_req, { userId, params }) => {
  try {
    const { id } = await params;
    // Sahiplik where'de — başkasının kaydı silinemez
    const res = await prisma.userBlockedBrand.deleteMany({ where: { id, userId } });
    if (res.count === 0) return NextResponse.json({ error: "Marka bulunamadı" }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[blocked-brands/:id DELETE]", err);
    return NextResponse.json({ error: "Sunucu hatası" }, { status: 500 });
  }
});
