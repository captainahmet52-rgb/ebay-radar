// Varyasyon grubunu dağıt (yalnız henüz yayınlanmamışsa) — üyeler tekil ilana döner.
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-helpers";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export const DELETE = requireAuth(async (_req, { userId, params }) => {
  const { id } = await params;
  const group = await prisma.ebayVariationGroup.findFirst({ where: { id, userId } });
  if (!group) return NextResponse.json({ error: "Grup bulunamadı" }, { status: 404 });
  if (group.status === "published" || group.status === "publishing") {
    return NextResponse.json(
      { error: "Yayındaki varyasyonlu ilan dağıtılamaz — önce eBay'de ilanı sonlandır" },
      { status: 409 }
    );
  }
  await prisma.$transaction([
    prisma.listing.updateMany({ where: { variationGroupId: id }, data: { variationGroupId: null, variantAspects: Prisma.DbNull } }),
    prisma.ebayVariationGroup.delete({ where: { id } }),
  ]);
  return NextResponse.json({ ok: true });
});
