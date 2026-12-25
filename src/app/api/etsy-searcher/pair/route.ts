// POST /api/etsy-searcher/pair — Etsy Arayıcı eklentisi tek seferlik kodu kalıcı anahtara çevirir.
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getClientIp, rateLimitAsync } from "@/lib/rate-limit";
import { pairAgent } from "@/lib/scanner/agents";

const Body = z.object({ code: z.string().trim().max(40) });

export async function POST(req: NextRequest) {
  const limit = await rateLimitAsync(`etsy-pair:${getClientIp(req)}`, 10, 15 * 60_000);
  if (!limit.allowed) return NextResponse.json({ error: "Çok fazla deneme. 15 dakika sonra tekrar dene." }, { status: 429 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  const paired = parsed.success ? await pairAgent(parsed.data.code.toUpperCase()) : null;
  if (!paired) return NextResponse.json({ error: "Kod geçersiz, kullanılmış ya da süresi dolmuş. Panelden yeni kod al." }, { status: 400 });
  return NextResponse.json(paired);
}
