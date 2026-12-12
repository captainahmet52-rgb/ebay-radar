// GET /api/kaptan/orders?filter=attention|all|placed|queue — Kaptan Paneli sipariş listesi.
import { NextResponse } from "next/server";
import { requireKaptan } from "@/lib/kaptan/access";
import { listKaptanOrders, type KaptanFilter } from "@/lib/kaptan/orders";

const FILTERS: KaptanFilter[] = ["attention", "all", "placed", "queue"];

export const GET = requireKaptan(async (req, { userId }) => {
  const f = req.nextUrl.searchParams.get("filter") as KaptanFilter | null;
  const filter = f && FILTERS.includes(f) ? f : "attention";
  return NextResponse.json({ orders: await listKaptanOrders(filter, userId) });
});
