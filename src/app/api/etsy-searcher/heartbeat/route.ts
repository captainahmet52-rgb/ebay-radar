// POST /api/etsy-searcher/heartbeat — 5 dakikada bir nabız; panelde "Şimdi çalıştır"a basıldıysa bir kez runNow döner.
import { NextResponse } from "next/server";
import { z } from "zod";
import { withRankAgent } from "@/lib/etsy/rank";
import { prisma } from "@/lib/prisma";
import { touchAgent } from "@/lib/scanner/agents";

const Body = z.object({ version: z.string().max(60).nullish().catch(null), nextRunAt: z.string().datetime().nullish().catch(null) });

export const POST = withRankAgent(async (req, agent) => {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });
  const { version, nextRunAt } = parsed.data;
  await touchAgent(agent, version ?? null);
  await prisma.scannerAgent.update({ where: { id: agent.id }, data: { nextRunAt: nextRunAt ? new Date(nextRunAt) : null } });
  const run = await prisma.scannerAgent.updateMany({ where: { id: agent.id, runRequestedAt: { not: null } }, data: { runRequestedAt: null } });
  return NextResponse.json({ runNow: run.count === 1 });
});
