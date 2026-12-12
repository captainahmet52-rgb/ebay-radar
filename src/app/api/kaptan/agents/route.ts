// GET/POST /api/kaptan/agents — tarama eklentileri: liste + yeni eklenti anahtarı (bir kez gösterilir).
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireKaptan } from "@/lib/kaptan/access";
import { createAgent, listAgents, SCANNER_MARKETS, SCANNER_ROLES } from "@/lib/scanner/agents";
import { queueStats } from "@/lib/scanner/requests";

export const GET = requireKaptan(async () => {
  const [agents, queues] = await Promise.all([listAgents(), queueStats()]);
  return NextResponse.json({ agents, queues });
});

const Body = z.object({
  name: z.string().trim().min(1).max(60),
  role: z.enum(SCANNER_ROLES),
  market: z.enum(SCANNER_MARKETS),
  vds: z.string().trim().max(60).nullish(),
});

export const POST = requireKaptan(async (req) => {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Ad, görev ve site gerekli" }, { status: 400 });
  const r = await createAgent(parsed.data);
  return NextResponse.json({ ok: true, id: r.id, key: r.key });
});
