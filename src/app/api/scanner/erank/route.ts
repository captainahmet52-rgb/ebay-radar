// POST /api/scanner/erank — eRank kelime eklentisi. a: next (sıradaki kelime) | result | stop.
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authenticateScanner, touchAgent } from "@/lib/scanner/agents";
import { nextKeyword, releaseAgentKeywords, saveResult } from "@/lib/etsy/erank";

const version = z.string().max(20).optional();
const count = z.number().int().min(0).max(1_000_000).optional().catch(undefined);
const Body = z.discriminatedUnion("a", [
  z.object({ a: z.literal("next"), version, resume: z.boolean().optional() }),
  z.object({ a: z.literal("stop"), version }),
  z.object({
    a: z.literal("result"),
    version,
    keyword: z.string().min(1).max(80),
    state: z.enum(["ok", "login", "blocked", "quota", "error"]),
    // İçerik erank-core'da savunmacı ayrıştırılır (satır sayısı ve metin uzunluğu orada sınırlı)
    payload: z.object({ stats: z.unknown(), near: z.unknown(), related: z.unknown(), competition: z.unknown(), difficulty: z.unknown() }).partial().optional(),
    quota: z.object({ used: count, limit: count, exceeded: z.boolean().optional().catch(undefined) }).nullish().catch(null),
    note: z.string().max(500).optional(),
  }),
]);

export async function POST(req: NextRequest) {
  const agent = await authenticateScanner(req);
  if (!agent) return NextResponse.json({ error: "Eklenti anahtarı geçersiz ya da kapatılmış" }, { status: 401 });
  if (agent.role !== "erank") return NextResponse.json({ error: "Bu anahtar eRank kelime eklentisine ait değil" }, { status: 403 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });
  const body = parsed.data;
  const current = await touchAgent(agent, body.version ?? null);

  if (body.a === "next") return NextResponse.json({ name: current.name, ...(await nextKeyword(current, body.resume === true)) });
  if (body.a === "stop") {
    await releaseAgentKeywords(current.id);
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json(await saveResult(current, body));
}
