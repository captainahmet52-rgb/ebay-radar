import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-helpers";

export const POST = requireAuth(async () => {
  return NextResponse.json({ error: "Üretim yalnızca admin panelinden başlatılabilir" }, { status: 403 });
});
