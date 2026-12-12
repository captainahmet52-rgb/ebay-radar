// POST /api/scanner/requests/lease {limit} — ürün verisi / ASIN toplayıcı eklentisi iş kiralar.
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authenticateScanner } from "@/lib/scanner/agents";
import { leaseRequests } from "@/lib/scanner/requests";

export async function POST(req: NextRequest) {
  const agent = await authenticateScanner(req);
  if (!agent) return NextResponse.json({ error: "Eklenti anahtarı geçersiz" }, { status: 401 });
  if (agent.role === "stock") return NextResponse.json({ error: "Stok kontrol eklentisi bu kuyruğu kullanmaz" }, { status: 403 });
  if (agent.status !== "active") return NextResponse.json({ ok: true, items: [], status: agent.status });
  const body = z.object({ limit: z.number().int().min(1).max(20).default(5) }).safeParse(await req.json().catch(() => ({})));
  return NextResponse.json({ ok: true, items: await leaseRequests(agent, body.success ? body.data.limit : 5) });
}
