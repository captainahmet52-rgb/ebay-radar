import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { etsyMediaDir } from "@/lib/etsy/media";

type RouteCtx = { params: Promise<{ file: string }> };
const FILE_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/i;

export async function GET(_req: Request, ctx: RouteCtx) {
  const { file } = await ctx.params;
  if (!FILE_PATTERN.test(file)) return NextResponse.json({ error: "Bulunamadı" }, { status: 404 });
  try {
    const bytes = await readFile(path.join(etsyMediaDir(), file));
    const mime = file.endsWith(".png") ? "image/png" : file.endsWith(".webp") ? "image/webp" : "image/jpeg";
    return new NextResponse(new Uint8Array(bytes), { headers: {
      "Content-Type": mime,
      "Cache-Control": "public, max-age=31536000, immutable",
      "Access-Control-Allow-Origin": "*",
      "X-Content-Type-Options": "nosniff",
    } });
  } catch {
    return NextResponse.json({ error: "Bulunamadı" }, { status: 404 });
  }
}
