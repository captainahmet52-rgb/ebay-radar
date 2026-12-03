import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { videoDownloadResponse } from "@/lib/video-download";

export const runtime = "nodejs";
export const maxDuration = 60;

/** GET /api/shopify/ad-video/[id]/download — bitmiş reklam videosunu indirir. */
export const GET = requireAuth(async (_req, { userId, params }) => {
  const { id } = await params;
  const job = await prisma.adVideoJob.findFirst({
    where: { id, userId },
    select: { videoUrl: true, status: true },
  });
  if (!job?.videoUrl || job.status !== "completed") {
    return NextResponse.json({ error: "Video hazır değil" }, { status: 404 });
  }
  return videoDownloadResponse(job.videoUrl, `reklam-video-${id}.mp4`, "ad-video/download");
});
