import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { advanceAdVideo } from "@/lib/ad-video/pipeline";

export const runtime = "nodejs";
export const maxDuration = 60;

const ROW_SELECT = {
  id: true,
  status: true,
  step: true,
  scenes: true,
  voiceText: true,
  audioUrl: true,
  composeRequestId: true,
  videoUrl: true,
  error: true,
  createdAt: true,
} as const;

/**
 * GET /api/shopify/ad-video/[id] — iş durumu. UI 5 sn'de bir yoklar; her yoklamada
 * iş bir adım ilerletilir (sahneler → birleştirme → bitti) ve güncel satır döner.
 */
export const GET = requireAuth(async (_req, { userId, params }) => {
  const { id } = await params;
  const job = await prisma.adVideoJob.findFirst({ where: { id, userId }, select: ROW_SELECT });
  if (!job) {
    return NextResponse.json({ error: "İş bulunamadı" }, { status: 404 });
  }

  await advanceAdVideo(job);
  const fresh = (await prisma.adVideoJob.findUnique({ where: { id }, select: ROW_SELECT })) ?? job;

  return NextResponse.json({
    job: {
      id: fresh.id,
      status: fresh.status,
      step: fresh.step,
      voiceText: fresh.voiceText,
      videoUrl: fresh.videoUrl,
      error: fresh.error,
      createdAt: fresh.createdAt,
    },
  });
});
