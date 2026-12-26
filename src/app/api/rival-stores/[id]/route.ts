// DELETE /api/rival-stores/[id] — sahiplik where'de.
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";

export const DELETE = requireAuth(async (_req, { userId, params }) => {
  const { id } = await params;
  const { count } = await prisma.userRivalStore.deleteMany({ where: { id, userId } });
  if (count === 0) return NextResponse.json({ error: "Mağaza bulunamadı." }, { status: 404 });
  return NextResponse.json({ ok: true });
});
