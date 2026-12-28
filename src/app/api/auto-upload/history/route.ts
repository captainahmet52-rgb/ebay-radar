import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";

export const GET = requireAuth(async (req, { userId }) => {
  const { searchParams } = new URL(req.url);
  const page = Math.max(1, parseInt(searchParams.get("page") ?? "1"));
  const limit = 20;

  const [logs, total] = await Promise.all([
    prisma.autoUploadLog.findMany({
      where: { userId },
      orderBy: { ranAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.autoUploadLog.count({ where: { userId } }),
  ]);

  return NextResponse.json({ logs, total, page });
});
