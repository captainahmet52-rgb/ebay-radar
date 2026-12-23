import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-helpers";
import { loadRadar, radarQuerySchema } from "@/lib/etsy/radar-query";

export const GET = requireAuth(async (request) => {
  const parsed = radarQuerySchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!parsed.success) return NextResponse.json({ error: "Geçersiz radar sorgusu" }, { status: 400 });
  try {
    const data = await loadRadar(parsed.data);
    return NextResponse.json({ data });
  } catch (error) {
    console.error("Etsy radar sorgusu başarısız", error);
    return NextResponse.json({ error: "Radar verisi alınamadı" }, { status: 500 });
  }
});
