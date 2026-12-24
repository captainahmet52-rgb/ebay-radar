import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/api-helpers";
import { loadResearch, retryResearch } from "@/lib/etsy/radar-research";

const notFound = () => NextResponse.json({ error: "Araştırma bulunamadı" }, { status: 404 });

export const GET = requireAdmin(async (_request, ctx) => {
  const { id } = await ctx.params;
  if (!z.string().uuid().safeParse(id).success) return notFound();
  try {
    const data = await loadResearch(ctx.userId, id);
    return data ? NextResponse.json({ data }) : notFound();
  } catch (error) {
    console.error("Etsy radar araştırması alınamadı", error);
    return NextResponse.json({ error: "Araştırma alınamadı" }, { status: 500 });
  }
});

const retrySchema = z.object({ phraseId: z.string().min(1).max(40).optional() });

export const POST = requireAdmin(async (request, ctx) => {
  const { id } = await ctx.params;
  if (!z.string().uuid().safeParse(id).success) return notFound();
  const parsed = retrySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });
  try {
    const data = await retryResearch(ctx.userId, id, parsed.data.phraseId);
    return data ? NextResponse.json({ data }) : notFound();
  } catch (error) {
    console.error("Etsy radar araştırması tekrar denenemedi", error);
    return NextResponse.json({ error: "Tekrar denenemedi" }, { status: 500 });
  }
});
