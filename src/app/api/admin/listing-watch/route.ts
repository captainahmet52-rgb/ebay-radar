// GET /api/admin/listing-watch — "İlan Takip" eklentisi (yalnız admin, VDS'te çalışır)
// için sitedeki herkesin yayındaki eBay ilanlarının listesi. Sayfa sayfa (cursor).
// Kimlik: admin hesabının eklenti anahtarı (Bearer). Site kullanıcılarına açık değil.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authenticateOrderBot } from "@/lib/extension-auth";
import { storeName } from "@/lib/store-name";

const PAGE_MAX = 1000;

export async function GET(req: NextRequest) {
  const adminId = await authenticateOrderBot(req);
  if (!adminId) return NextResponse.json({ error: "Admin anahtarı geçersiz" }, { status: 401 });

  const cursor = req.nextUrl.searchParams.get("cursor") || undefined;
  const take = Math.min(PAGE_MAX, Math.max(1, Number(req.nextUrl.searchParams.get("take")) || PAGE_MAX));

  const rows = await prisma.listing.findMany({
    where: { status: "active", ebayListingId: { not: null } },
    orderBy: { id: "asc" },
    take,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    select: {
      id: true,
      ebayListingId: true,
      ebaySite: true,
      createdAt: true,
      product: { select: { title: true } },
      ebayAccount: { select: { ebayUserId: true, ebayUsername: true } },
      user: { select: { email: true } },
    },
  });

  return NextResponse.json({
    items: rows.map((r) => ({
      itemId: r.ebayListingId,
      site: r.ebaySite,
      title: (r.product?.title ?? "").slice(0, 80),
      store: storeName(r.ebayAccount),
      owner: r.user.email,
      listedAt: r.createdAt.toISOString(),
    })),
    nextCursor: rows.length === take ? rows[rows.length - 1].id : null,
  });
}
