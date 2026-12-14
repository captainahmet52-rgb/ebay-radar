// POST /api/scanner/requests/results — ürün verisi / arama sonuçları.
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authenticateScanner } from "@/lib/scanner/agents";
import { markLastWork } from "@/lib/scanner/last-work";
import { submitRequestResults } from "@/lib/scanner/requests";

const Item = z.object({
  id: z.string().min(1).max(40),
  ok: z.boolean(),
  result: z.unknown().optional(),
  error: z.string().max(300).nullish(),
});

export async function POST(req: NextRequest) {
  const agent = await authenticateScanner(req);
  if (!agent) return NextResponse.json({ error: "Eklenti anahtarı geçersiz" }, { status: 401 });
  const raw = await req.text();
  if (raw.length > 2_000_000) return NextResponse.json({ error: "Veri çok büyük" }, { status: 413 });
  let json: unknown = null;
  try {
    json = JSON.parse(raw || "null");
  } catch {
    return NextResponse.json({ error: "Geçersiz JSON" }, { status: 400 });
  }
  const parsed = z.object({ results: z.array(Item).max(20) }).safeParse(json);
  if (!parsed.success) return NextResponse.json({ error: "Geçersiz sonuç verisi" }, { status: 400 });
  const out = await submitRequestResults(agent, parsed.data.results);
  // Gerçek iş: en az bir sonuç başarıyla kabul edildi (takılma tespiti için son iş zamanı)
  if (out.done > 0) await markLastWork(agent.id);
  return NextResponse.json({ ok: true, ...out });
}
