import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";

const LIST_LIMIT = 100;

/**
 * GET /api/admin/etsy/extensions — eklenti sinyalleri. lastShape yalnız Etsy verisinin
 * YAPISIDIR (alan adları/tipler), müşteri bilgisi içermez; sipariş okuyucuyu ayarlamak için.
 */
export const GET = requireAdmin(async () => {
  const items = await prisma.etsyExtensionPing.findMany({
    orderBy: { seenAt: "desc" },
    take: LIST_LIMIT,
  });
  return NextResponse.json({ items }, { headers: { "Cache-Control": "no-store" } });
});
