// Takıldı uyarıları: Redis'ten son iş zamanları (tek MGET) + kapasite satırları → eklenti uyarıları.
// Telegram bildirimi de burada (eklenti başına saatte en çok bir kez).
import { agentLiveness } from "./agent-status";
import { buildAlerts, decideAlert, PROCESS_START, roleHasWork, type AgentAlert } from "./agent-alert";
import { workloadByMarket, type AgentCapacity, type AgentRowLite } from "./capacity";
import { claimStuckNotice, getLastWork } from "@/lib/scanner/last-work";
import { notifyOperators, notifyOwner } from "@/lib/ops/notify";

/** Liste ekranı için: tüm eklentilerin uyarıları (Redis'e tek MGET). */
export async function loadAlerts(rows: AgentRowLite[], capacity: AgentCapacity[], now: Date): Promise<Map<string, Exclude<AgentAlert, null>>> {
  const lastWork = await getLastWork(rows.map((r) => r.id));
  return buildAlerts(rows.map((r) => ({ ...r, liveness: agentLiveness(r, now) })), capacity, lastWork, now);
}

/** Uyarılı eklentiler (kısa liste: Kaptan ana sayfa şeridi için). */
export function alertedList(rows: Pick<AgentRowLite, "id" | "name">[], alerts: Map<string, Exclude<AgentAlert, null>>) {
  return rows.filter((r) => alerts.has(r.id)).map((r) => ({ id: r.id, name: r.name, alert: alerts.get(r.id) as Exclude<AgentAlert, null> }));
}

interface HeartbeatAgent {
  id: string;
  name: string;
  vds: string | null;
  role: string;
  market: string;
  status: string;
  lastSeenAt: Date | null;
  restUntil: Date | null;
  createdAt: Date;
}

/**
 * Nabız geldiğinde: bu eklenti "nabız taze ama iş bitirmiyor" ise operatöre bildir (saatte bir).
 * Sağlıklı eklentiye maliyeti tek Redis GET; DB sorgusu yalnız şüphede çalışır. Hata fırlatmaz.
 */
export async function notifyIfStuck(agent: HeartbeatAgent, now: Date = new Date()): Promise<boolean> {
  try {
    const lastWork = (await getLastWork([agent.id])).get(agent.id) ?? null;
    const liveness = agentLiveness(agent, now);
    // Ucuz ön eleme: iş = true varsayarak karar; "stuck" çıkmazsa DB'ye hiç gitme
    const suspect = decideAlert({ liveness, createdAt: agent.createdAt, lastWorkAt: lastWork, hasWork: true, role: agent.role, watchSince: PROCESS_START }, now);
    if (suspect !== "stuck") return false;
    const workload = await workloadByMarket(now);
    const cap = (["stock", "product", "asin"] as const).flatMap((role) =>
      (["US", "UK"] as const).map((market) => ({ role, market, workload: workload[role][market].workload, backlog: workload[role][market].backlog }))
    );
    if (!roleHasWork(agent.role, agent.market, cap)) return false;
    if (!(await claimStuckNotice(agent.id))) return false;
    const who = agent.vds ? `${agent.vds} · ${agent.name}` : agent.name;
    const text = `TAKILDI: ${who} — nabız geliyor ama uzun süredir iş bitirmiyor (Amazon doğrulaması olabilir). VDS'e uzak masaüstüyle (RDP) bağlanıp bak.`;
    await notifyOperators(text, { dedupeKey: `stuck.${agent.id}`, dedupeMs: 3600_000 });
    await notifyOwner("urgent", text, { dedupeKey: `stuck.${agent.id}`, dedupeMs: 3600_000 });
    return true;
  } catch (err) {
    console.error("[scanner] takılma bildirimi başarısız:", err instanceof Error ? err.message : err);
    return false;
  }
}

