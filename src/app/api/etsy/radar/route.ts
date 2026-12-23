import { NextResponse } from "next/server";
import { requireAdmin, requireAuth } from "@/lib/api-helpers";
import { loadRadar, radarQuerySchema } from "@/lib/etsy/radar-query";

const handler: Parameters<typeof requireAuth>[0] = async (request) => {
  const parsed = radarQuerySchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!parsed.success) return NextResponse.json({ error: "Geçersiz radar sorgusu" }, { status: 400 });
  try {
    const data = await loadRadar(parsed.data);
    return NextResponse.json({ data });
  } catch (error) {
    console.error("Etsy radar sorgusu başarısız", error);
    return NextResponse.json({ error: "Radar verisi alınamadı" }, { status: 500 });
  }
};

const userGet = requireAuth(handler);
const adminGet = requireAdmin(handler);

export const GET: typeof userGet = (request, ctx) =>
  (request.nextUrl.searchParams.get("section") === "china" ? adminGet : userGet)(request, ctx);
