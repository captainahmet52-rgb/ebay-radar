// POST /api/scanner/heartbeat — tarama eklentisinin nabzı. Dönen: rol, site, durum, tempo ayarları.
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authenticateScanner, touchAgent } from "@/lib/scanner/agents";

/** İnsan hızında çalışma: sayfalar arası bekleme, mola (ms). Eklenti bunlara uyar. */
const PACE = {
  stock: { gapMin: 20_000, gapMax: 40_000, breakEvery: 10, breakMin: 120_000, breakMax: 300_000, batch: 10 },
  product: { gapMin: 20_000, gapMax: 40_000, breakEvery: 10, breakMin: 120_000, breakMax: 300_000, batch: 10 },
  asin: { gapMin: 10_000, gapMax: 30_000, breakEvery: 4, breakMin: 300_000, breakMax: 600_000, batch: 4 },
} as const;

export async function POST(req: NextRequest) {
  const agent = await authenticateScanner(req);
  if (!agent) return NextResponse.json({ error: "Eklenti anahtarı geçersiz ya da kapatılmış" }, { status: 401 });
  const body = z.object({ version: z.string().max(20).nullish() }).safeParse(await req.json().catch(() => ({})));
  const a = await touchAgent(agent, body.success ? body.data.version ?? null : null);
  return NextResponse.json({
    ok: true,
    agent: { name: a.name, role: a.role, market: a.market, status: a.status, restUntil: a.restUntil },
    pace: PACE[a.role as keyof typeof PACE] ?? PACE.stock,
  });
}
