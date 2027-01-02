import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-helpers";
import { flowError } from "@/lib/etsy/route-utils";
import { refreshLabel } from "@/lib/etsy/supplier-orders";

/** POST /api/etsy/supplier-orders/[id]/label — etiket gelmediyse tekrar dener. */
export const POST = requireAuth(async (_req, { userId, params }) => {
  try {
    const { id } = await params;
    return NextResponse.json({ ready: await refreshLabel(userId, id) });
  } catch (err) {
    return flowError(err, "etsy/supplier-orders label");
  }
});
