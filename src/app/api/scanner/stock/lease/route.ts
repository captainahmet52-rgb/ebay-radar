// POST /api/scanner/stock/lease {limit} — stok kontrol eklentisi sıradaki ürünleri kiralar.
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authenticateScanner } from "@/lib/scanner/agents";
import { leaseStockBatch, MAX_LEASE } from "@/lib/scanner/stock";

export async function POST(req: NextRequest) {
  const agent = await authenticateScanner(req);
  if (!agent) return NextResponse.json({ error: "Eklenti anahtarı geçersiz" }, { status: 401 });
  if (agent.role !== "stock") return NextResponse.json({ error: "Bu eklentinin görevi stok kontrol değil" }, { status: 403 });
  if (agent.status !== "active") return NextResponse.json({ ok: true, items: [], status: agent.status });
  const body = z.object({ limit: z.number().int().min(1).max(MAX_LEASE).default(10) }).safeParse(await req.json().catch(() => ({})));
  return NextResponse.json({ ok: true, items: await leaseStockBatch(agent, body.success ? body.data.limit : 10) });
}
