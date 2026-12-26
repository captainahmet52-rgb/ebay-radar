// GET /api/rival-stores/products?page=N — rakip mağazalardan bulunan ürünler.
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-helpers";
import { canViewRivalProducts, findRivalProducts, RIVAL_ACCESS_ERROR } from "@/lib/rival-stores";

const PAGE_SIZE = 25;

export const GET = requireAuth(async (req, { userId }) => {
  if (!(await canViewRivalProducts(userId))) return NextResponse.json({ error: RIVAL_ACCESS_ERROR }, { status: 403 });
  const page = Math.min(10_000, Math.max(1, Math.floor(Number(req.nextUrl.searchParams.get("page"))) || 1));
  const { total, items } = await findRivalProducts(userId, (page - 1) * PAGE_SIZE, PAGE_SIZE);
  return NextResponse.json({ data: items, total, page, pageSize: PAGE_SIZE });
});
