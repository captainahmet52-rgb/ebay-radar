import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";

export async function POST(_req: Request) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Giriş gerekli" }, { status: 401 });
  return NextResponse.json({ error: "Üretim yalnızca admin panelinden başlatılabilir" }, { status: 403 });
}
