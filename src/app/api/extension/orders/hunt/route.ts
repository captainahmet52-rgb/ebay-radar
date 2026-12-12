// GET /api/extension/orders/hunt — satıcı eklentisinin kayıp sipariş avı listesi.
// Satıcının KENDİ Amazon hesabıyla verdiği, takibi 3 günü geçen siparişler.
// Sonuç her sipariş için POST /api/extension/orders/[id] { action: "hunt" } ile döner.
import { NextRequest, NextResponse } from "next/server";
import { authenticateExtension } from "@/lib/extension-auth";
import { huntTasksForUser } from "@/lib/order-bot/lost-hunt";

export async function GET(req: NextRequest) {
  const userId = await authenticateExtension(req);
  if (!userId) return NextResponse.json({ error: "Eklenti anahtarı geçersiz" }, { status: 401 });
  const tasks = await huntTasksForUser(userId);
  return NextResponse.json({ tasks });
}
