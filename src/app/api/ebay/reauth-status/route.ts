import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";

/** Bağlantısı kopmuş (needsReauth) mağazalar — dashboard banner'ı için hafif uç. Token alanı yok. */
export const GET = requireAuth(async (_req, { userId }) => {
  const stores = await prisma.ebayAccount.findMany({
    where: { userId, needsReauth: true },
    select: { id: true, ebayUserId: true, ebayUsername: true, reauthSince: true },
    orderBy: { reauthSince: "asc" },
    take: 50,
  });
  return NextResponse.json({ data: stores });
});
