import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/api-helpers";
import { ETSY_CATALOG } from "@/lib/etsy-catalog";
import { flowError } from "@/lib/etsy/route-utils";
import { listSuppliers, makeSupplier } from "@/lib/etsy/supplier-admin";

const schema = z.object({
  email: z.string().trim().email().max(200),
  category: z.enum(ETSY_CATALOG.map((c) => c.name) as [string, ...string[]]),
});

/** GET /api/admin/etsy/suppliers */
export const GET = requireAdmin(async () => NextResponse.json({ items: await listSuppliers() }));

/** POST /api/admin/etsy/suppliers — {email, category}: kayıtlı kullanıcıyı tedarikçi yapar. */
export const POST = requireAdmin(async (req) => {
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "E-posta ve kategori gerekli" }, { status: 400 });
  try {
    await makeSupplier(parsed.data.email, parsed.data.category);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return flowError(err, "admin/etsy/suppliers POST");
  }
});
