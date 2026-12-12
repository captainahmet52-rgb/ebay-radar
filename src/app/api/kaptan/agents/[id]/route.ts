// PATCH/DELETE /api/kaptan/agents/[id] — eklentiyi durdur / devam ettir (CAPTCHA elle çözüldü) / VDS adı / sil.
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireKaptan } from "@/lib/kaptan/access";

const Body = z.object({
  action: z.enum(["resume", "disable"]).optional(),
  vds: z.string().trim().max(60).nullish(),
  name: z.string().trim().min(1).max(60).optional(),
});

export const PATCH = requireKaptan(async (req, { params }) => {
  const { id } = await params;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });
  const { action, vds, name } = parsed.data;
  const r = await prisma.scannerAgent.updateMany({
    where: { id },
    data: {
      ...(action === "resume" ? { status: "active", restUntil: null, captchaAt: null } : {}),
      ...(action === "disable" ? { status: "disabled" } : {}),
      ...(vds !== undefined ? { vds: vds || null } : {}),
      ...(name ? { name } : {}),
    },
  });
  if (r.count === 0) return NextResponse.json({ error: "Eklenti bulunamadı" }, { status: 404 });
  return NextResponse.json({ ok: true });
});

export const DELETE = requireKaptan(async (_req, { params }) => {
  const { id } = await params;
  await prisma.product.updateMany({ where: { scanLeasedBy: id }, data: { scanLeaseUntil: null, scanLeasedBy: null } });
  await prisma.scannerAgent.deleteMany({ where: { id } });
  return NextResponse.json({ ok: true });
});
