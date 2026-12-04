import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { flowError } from "@/lib/etsy/route-utils";
import { refreshLabel } from "@/lib/etsy/supplier-orders";

/** POST /api/etsy/supplier-orders/[id]/label — etiket gelmediyse tekrar dener. */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Giriş gerekli" }, { status: 401 });
  try {
    const { id } = await params;
    return NextResponse.json({ ready: await refreshLabel(session.user.id, id) });
  } catch (err) {
    return flowError(err, "etsy/supplier-orders label");
  }
}
