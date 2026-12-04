import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-helpers";
import { flowError } from "@/lib/etsy/route-utils";
import { removeSupplier } from "@/lib/etsy/supplier-admin";

/** DELETE /api/admin/etsy/suppliers/[id] — tedarikçiliği kaldırır. */
export const DELETE = requireAdmin(async (_req, ctx) => {
  try {
    const { id } = await ctx.params;
    await removeSupplier(id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return flowError(err, "admin/etsy/suppliers DELETE");
  }
});
