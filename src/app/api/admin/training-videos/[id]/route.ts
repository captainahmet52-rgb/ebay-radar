import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { trainingVideoUpdate } from "@/lib/training-videos";

/** PATCH /api/admin/training-videos/[id] — başlık/açıklama/bölüm/sıra/yayında. */
export const PATCH = requireAdmin(async (req, ctx) => {
  const { id } = await ctx.params;
  const parsed = trainingVideoUpdate.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Bilgiler hatalı." }, { status: 400 });
  const res = await prisma.trainingVideo.updateMany({ where: { id }, data: parsed.data });
  if (res.count === 0) return NextResponse.json({ error: "Video bulunamadı." }, { status: 404 });
  const item = await prisma.trainingVideo.findUnique({ where: { id } });
  return NextResponse.json({ item });
});

/** DELETE /api/admin/training-videos/[id] */
export const DELETE = requireAdmin(async (_req, ctx) => {
  const { id } = await ctx.params;
  const res = await prisma.trainingVideo.deleteMany({ where: { id } });
  if (res.count === 0) return NextResponse.json({ error: "Video bulunamadı." }, { status: 404 });
  return NextResponse.json({ ok: true });
});
