import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { isSupplier, supplierQueue } from "@/lib/etsy/supplier-orders";

/** GET /api/supplier/orders — tedarikçinin sipariş kuyruğu. */
export async function GET() {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Giriş gerekli" }, { status: 401 });
  const supplier = await isSupplier(session.user.id);
  if (!supplier) return NextResponse.json({ error: "Bu sayfa yalnız tedarikçiler için" }, { status: 403 });
  return NextResponse.json({ category: supplier.category, orders: await supplierQueue(session.user.id) });
}
