import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-helpers";
import { adminOrders } from "@/lib/etsy/supplier-admin";

/** GET /api/admin/etsy/orders — son 200 tedarikçi siparişi. */
export const GET = requireAdmin(async () => NextResponse.json({ items: await adminOrders() }));
