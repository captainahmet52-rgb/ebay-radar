import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { advanceScan } from "@/lib/competitor-ads/pipeline";

export const runtime = "nodejs";
export const maxDuration = 90; // bitiş yoklaması: dataset + Haiku özeti (≤40 sn)

const SELECT = {
  id: true,
  keyword: true,
  status: true,
  apifyRunId: true,
  ads: true,
  analysis: true,
  error: true,
  createdAt: true,
} as const;

/**
 * GET /api/shopify/competitor-ads/[id] — tarama durumu. UI 5 sn'de bir yoklar;
 * her yoklamada Apify run'ı kontrol edilir, bittiyse sonuç işlenir.
 */
export const GET = requireAuth(async (_req, { userId, params }) => {
  const { id } = await params;
  const scan = await prisma.competitorAdScan.findFirst({ where: { id, userId }, select: SELECT });
  if (!scan) {
    return NextResponse.json({ error: "Tarama bulunamadı" }, { status: 404 });
  }

  await advanceScan(scan);
  const fresh = (await prisma.competitorAdScan.findUnique({ where: { id }, select: SELECT })) ?? scan;

  return NextResponse.json({
    scan: {
      id: fresh.id,
      keyword: fresh.keyword,
      status: fresh.status,
      ads: fresh.ads ?? [],
      analysis: fresh.analysis,
      error: fresh.error,
      createdAt: fresh.createdAt,
    },
  });
});
