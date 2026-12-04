import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { flowError } from "@/lib/etsy/route-utils";
import { isSupplier, supplierMove } from "@/lib/etsy/supplier-orders";

const schema = z.object({ action: z.enum(["start", "ship"]) });

/** POST /api/supplier/orders/[id] — {action: start | ship} */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Giriş gerekli" }, { status: 401 });
  if (!(await isSupplier(session.user.id))) return NextResponse.json({ error: "Yetkisiz" }, { status: 403 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });
  try {
    const { id } = await params;
    await supplierMove(session.user.id, id, parsed.data.action === "start" ? "in_production" : "shipped");
    return NextResponse.json({ ok: true });
  } catch (err) {
    return flowError(err, "supplier/orders POST");
  }
}
