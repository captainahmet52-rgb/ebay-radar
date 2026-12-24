import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/api-helpers";
import { loadMatch, matchKeySchema, requestMatch } from "@/lib/etsy/radar-match";

const schema = z.object({ listingId: matchKeySchema });
const invalid = () => NextResponse.json({ error: "Geçersiz ürün numarası" }, { status: 400 });

export const GET = requireAdmin(async (request) => {
  const parsed = schema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!parsed.success) return invalid();
  try {
    return NextResponse.json({ data: await loadMatch(parsed.data.listingId) });
  } catch (error) {
    console.error("Etsy radar benzer ürünleri alınamadı", error);
    return NextResponse.json({ error: "Benzer ürünler alınamadı" }, { status: 500 });
  }
});

export const POST = requireAdmin(async (request) => {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalid();
  try {
    const data = await requestMatch(parsed.data.listingId);
    if (!data) return NextResponse.json({ error: "Ürün bulunamadı" }, { status: 404 });
    return NextResponse.json({ data });
  } catch (error) {
    console.error("Etsy radar benzer araması başlatılamadı", error);
    return NextResponse.json({ error: "Arama başlatılamadı" }, { status: 500 });
  }
});
