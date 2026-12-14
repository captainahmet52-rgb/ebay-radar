// GET/POST /api/kaptan/agents — tarama eklentileri: liste (canlılık + sunucu + kapasite) ve yeni eklenti anahtarı (bir kez gösterilir).
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireKaptan } from "@/lib/kaptan/access";
import { agentLiveness, livenessText } from "@/lib/kaptan/agent-status";
import { ALERT_TEXT } from "@/lib/kaptan/agent-alert";
import { loadAlerts } from "@/lib/kaptan/agent-alert-load";
import { getCapacityWithAgents, sampleOf } from "@/lib/kaptan/capacity";
import { KaptanServerError, requireOpenServer } from "@/lib/kaptan/servers";
import { createAgent, ROLE_LABEL, SCANNER_MARKETS, SCANNER_ROLES, type ScannerRole } from "@/lib/scanner/agents";
import { queueStats } from "@/lib/scanner/requests";

export const GET = requireKaptan(async () => {
  const [{ rows, capacity, now }, queues, servers] = await Promise.all([
    getCapacityWithAgents(),
    queueStats(),
    prisma.kaptanServer.findMany({ orderBy: { createdAt: "asc" }, take: 200, select: { id: true, name: true, ip: true, provider: true, note: true, status: true } }),
  ]);
  const alerts = await loadAlerts(rows, capacity, now).catch(() => new Map());
  const agents = rows.map((a) => {
    const liveness = agentLiveness(a, now);
    const alert = alerts.get(a.id) ?? null;
    return {
      id: a.id,
      name: a.name,
      role: a.role,
      roleLabel: ROLE_LABEL[a.role as ScannerRole] ?? a.role,
      market: a.market,
      serverId: a.serverId,
      keyHint: a.keyHint,
      status: a.status,
      version: a.version,
      lastSeenAt: a.lastSeenAt,
      lastError: a.lastError,
      throttled: a.throttled,
      today: sampleOf(a, now).todayCount,
      total: a.totalCount,
      liveness,
      livenessText: alert ? ALERT_TEXT[alert as keyof typeof ALERT_TEXT] : livenessText(liveness, a.lastSeenAt, now),
      alert,
    };
  });
  return NextResponse.json({ agents, capacity, queues, servers });
});

const Body = z.object({
  name: z.string().trim().max(60).optional(),
  role: z.enum(SCANNER_ROLES),
  market: z.enum(SCANNER_MARKETS),
  serverId: z.string().trim().min(1, "Hangi sunucuya kurduğunu seç").max(40),
});

/** Ad boşsa "Stok kontrol 7": aynı roldeki en büyük numara + 1 (eklenti rozetinde de bu numara görünür). */
async function autoName(role: ScannerRole): Promise<string> {
  const label = ROLE_LABEL[role];
  const names = await prisma.scannerAgent.findMany({ where: { role }, select: { name: true }, take: 500 });
  const max = names.reduce((m, n) => {
    const hit = n.name.startsWith(label) ? /^\s*(\d+)/.exec(n.name.slice(label.length)) : null;
    return hit ? Math.max(m, Number(hit[1])) : m;
  }, 0);
  return `${label} ${max + 1}`;
}

export const POST = requireKaptan(async (req) => {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Çalışma türü, site ve sunucu gerekli" }, { status: 400 });
  try {
    const server = await requireOpenServer(parsed.data.serverId);
    const name = parsed.data.name || (await autoName(parsed.data.role));
    const r = await createAgent({ name, role: parsed.data.role, market: parsed.data.market, vds: server.name });
    await prisma.scannerAgent.update({ where: { id: r.id }, data: { serverId: server.id } });
    return NextResponse.json({ ok: true, id: r.id, key: r.key, name });
  } catch (e) {
    if (e instanceof KaptanServerError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
});
