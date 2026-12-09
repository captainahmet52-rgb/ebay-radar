import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const LIST_LIMIT = 200;

/** GET /api/training-videos — giriş yapmış kullanıcıya yayındaki eğitim videoları. */
export async function GET() {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Giriş gerekli" }, { status: 401 });
  const items = await prisma.trainingVideo.findMany({
    where: { active: true },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    select: { id: true, title: true, description: true, youtubeId: true, platform: true },
    take: LIST_LIMIT,
  });
  return NextResponse.json({ items });
}
