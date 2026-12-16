import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";

export const GET = requireAdmin(async () => {
  const stores = await prisma.etsyStore.findMany({
    orderBy: { createdAt: "desc" }, take: 100,
    select: {
      id: true, name: true, category: true, subCategory: true, currency: true,
      status: true, paymentStatus: true, plan: true, extraImages: true, planExpiresAt: true,
      automationActive: true, nextRunAt: true, lastRunAt: true,
      user: { select: { email: true } },
    },
  });
  return NextResponse.json({ stores }, { headers: { "Cache-Control": "no-store" } });
});
