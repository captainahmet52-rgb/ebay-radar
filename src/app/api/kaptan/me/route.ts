// GET /api/kaptan/me — menüde "Kaptan Paneli" linki görünsün mü? Rol DB'den + ADMIN_EMAIL'den
// okunur (oturumdaki rol girişte donar; sonradan Kaptan yapılan kişi çıkış yapmadan da görsün).

import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { kaptanRoleOf } from "@/lib/kaptan/access";

export async function GET(): Promise<NextResponse> {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ kaptan: null });
  const role = await kaptanRoleOf(session.user.id);
  return NextResponse.json({ kaptan: role }, { headers: { "Cache-Control": "no-store" } });
}
