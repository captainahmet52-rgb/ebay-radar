import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/api-helpers";
import { createResearch, listResearch } from "@/lib/etsy/radar-research";

const source = z.enum(["aliexpress", "1688"]);
const listSchema = z.object({ source });
const createSchema = z.object({ source, term: z.string().trim().min(2).max(60).regex(/^\P{Cc}+$/u) });
const invalid = () => NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });

export const GET = requireAdmin(async (request, ctx) => {
  const parsed = listSchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!parsed.success) return invalid();
  try {
    return NextResponse.json({ data: await listResearch(ctx.userId, parsed.data.source) });
  } catch (error) {
    console.error("Etsy radar araştırmaları alınamadı", error);
    return NextResponse.json({ error: "Araştırmalar alınamadı" }, { status: 500 });
  }
});

export const POST = requireAdmin(async (request, ctx) => {
  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalid();
  try {
    const result = await createResearch(ctx.userId, parsed.data.source, parsed.data.term);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ data: result.research }, { status: 201 });
  } catch (error) {
    console.error("Etsy radar araştırması başlatılamadı", error);
    return NextResponse.json({ error: "Araştırma başlatılamadı" }, { status: 500 });
  }
});
