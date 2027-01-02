// Paylaşılan mağazalar: GET listeler (yönetici değilse boş), POST birini açar ya da kapatır.
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/api-helpers";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isAdminEmail, SHARED_OWNER_IDS, SHARED_STORE_COOKIE, viewedOwnerId } from "@/lib/shared-store";
import { storeName } from "@/lib/store-name";

const VIEW_SECONDS = 12 * 60 * 60;
const bodySchema = z.object({ ownerId: z.string().refine((id) => SHARED_OWNER_IDS.includes(id)).nullable() });

export async function GET(req: NextRequest) {
  const session = await auth();
  if (!isAdminEmail(session?.user?.email)) return NextResponse.json({ stores: [], viewing: null });
  if (new URL(req.url).searchParams.get("panel") === "etsy") {
    const stores = await prisma.etsyStore.findMany({
      where: { userId: { in: [...SHARED_OWNER_IDS] }, status: "active" },
      select: { userId: true, name: true },
      orderBy: { createdAt: "asc" },
    });
    return NextResponse.json({ stores: stores.map((store) => ({ ownerId: store.userId, name: store.name })), viewing: viewedOwnerId(req, session?.user?.email) });
  }
  const accounts = await prisma.ebayAccount.findMany({
    where: { userId: { in: [...SHARED_OWNER_IDS] } },
    select: { userId: true, ebayUserId: true, ebayUsername: true },
    orderBy: { createdAt: "asc" },
  });
  return NextResponse.json({
    stores: accounts.map((a) => ({ ownerId: a.userId, name: storeName(a) })),
    viewing: viewedOwnerId(req, session?.user?.email),
  });
}

export const POST = requireAdmin(async (req) => {
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Bu mağaza seninle paylaşılmamış" }, { status: 400 });
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SHARED_STORE_COOKIE, parsed.data.ownerId ?? "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: parsed.data.ownerId ? VIEW_SECONDS : 0,
  });
  return res;
});
