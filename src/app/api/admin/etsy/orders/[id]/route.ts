import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/api-helpers";
import { flowError } from "@/lib/etsy/route-utils";
import { cancelOrder, reassignOrder } from "@/lib/etsy/supplier-admin";

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("reassign"), supplierUserId: z.string().min(1).max(40) }),
  z.object({ action: z.literal("cancel") }),
]);

/** POST /api/admin/etsy/orders/[id] — {action: reassign, supplierUserId} | {action: cancel} */
export const POST = requireAdmin(async (req, ctx) => {
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });
  try {
    const { id } = await ctx.params;
    if (parsed.data.action === "reassign") {
      await reassignOrder(id, parsed.data.supplierUserId);
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ ok: true, ...(await cancelOrder(id)) });
  } catch (err) {
    return flowError(err, "admin/etsy/orders POST");
  }
});
