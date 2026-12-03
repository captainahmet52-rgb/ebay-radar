import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { videoDownloadResponse } from "@/lib/video-download";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * GET /api/shopify/ugc-video/[id]/download — videoyu indirir.
 * fal CDN'den çekilir, faststart uygulanır (açılış kasması fix'i) ve dosya
 * olarak döner — yerel depolama gerekmez.
 */
export const GET = requireAuth(async (_req, { userId, params }) => {
  const { id } = await params;
  const job = await prisma.ugcVideoJob.findFirst({
    where: { id, userId },
    select: { videoUrl: true, status: true },
  });
  if (!job?.videoUrl || job.status !== "completed") {
    return NextResponse.json({ error: "Video hazır değil" }, { status: 404 });
  }
  return videoDownloadResponse(job.videoUrl, `ugc-video-${id}.mp4`, "ugc-video/download");
});
