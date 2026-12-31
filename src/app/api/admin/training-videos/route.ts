import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { parseSiteVideoPath, parseYoutubeId, trainingVideoCreate } from "@/lib/training-videos";

const LIST_LIMIT = 500;

/** GET /api/admin/training-videos — tüm videolar (kapalılar dahil). */
export const GET = requireAdmin(async () => {
  const items = await prisma.trainingVideo.findMany({
    orderBy: [{ platform: "asc" }, { sortOrder: "asc" }, { createdAt: "asc" }],
    take: LIST_LIMIT,
  });
  return NextResponse.json({ items });
});

/** POST /api/admin/training-videos — {title, url, platform, description?, sortOrder?, active?} */
export const POST = requireAdmin(async (req) => {
  const parsed = trainingVideoCreate.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Başlık, link ve bölüm gerekli." }, { status: 400 });
  const { url, ...rest } = parsed.data;
  const youtubeId = parseSiteVideoPath(url) ?? parseYoutubeId(url);
  if (!youtubeId) return NextResponse.json({ error: "Geçerli bir site video yolu ya da YouTube linki gir." }, { status: 400 });
  const item = await prisma.trainingVideo.create({ data: { ...rest, description: rest.description || null, youtubeId } });
  return NextResponse.json({ item });
});
