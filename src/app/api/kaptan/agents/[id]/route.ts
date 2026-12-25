// PATCH/DELETE /api/kaptan/agents/[id] — eklentiyi durdur / devam ettir (CAPTCHA elle çözüldü) / sunucuya ata / yeniden adlandır / sil.
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireKaptan } from "@/lib/kaptan/access";
import { KaptanServerError, requireOpenServer } from "@/lib/kaptan/servers";

const Body = z.object({
  action: z.enum(["resume", "disable"]).optional(),
  /** Eski serbest metin (geriye uyum) */
  vds: z.string().trim().max(60).nullish(),
  /** KaptanServer.id; null → sunucu seçilmemiş */
  serverId: z.string().trim().min(1).max(40).nullable().optional(),
  name: z.string().trim().min(1).max(60).optional(),
  note: z.string().trim().max(500).optional(),
});

export const PATCH = requireKaptan(async (req, { params }) => {
  const { id } = await params;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });
  const { action, vds, serverId, name, note } = parsed.data;

  let serverPatch: { serverId: string | null; vds: string | null } | null = null;
  if (serverId !== undefined) {
    try {
      // Sunucu adı eski "vds" alanına da yazılır → CAPTCHA bildirimleri hangi sunucu olduğunu söyler
      serverPatch = serverId === null ? { serverId: null, vds: null } : { serverId, vds: (await requireOpenServer(serverId)).name };
    } catch (e) {
      if (e instanceof KaptanServerError) return NextResponse.json({ error: e.message }, { status: e.status });
      throw e;
    }
  }

  const r = await prisma.scannerAgent.updateMany({
    where: { id },
    data: {
      ...(action === "resume" ? { status: "active", restUntil: null, captchaAt: null } : {}),
      ...(action === "disable" ? { status: "disabled" } : {}),
      ...(vds !== undefined && !serverPatch ? { vds: vds || null } : {}),
      ...(serverPatch ?? {}),
      ...(name ? { name } : {}),
      ...(note !== undefined ? { note: note || null } : {}),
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
