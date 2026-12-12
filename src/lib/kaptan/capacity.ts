// Eklenti kapasitesi: "bu iş için kaç eklenti lazım, kaç tane açık?" (rol × site).
// Matematik saf fonksiyonlarda (computeCapacity / estimatePerAgentDaily — test edilir);
// getAgentCapacity yalnız ucuz sayımlarla (count / groupBy) girdileri toplar, tabloları belleğe çekmez.

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { agentLiveness, isActiveLiveness, type AgentLiveness } from "@/lib/kaptan/agent-status";

export type CapacityRole = "stock" | "product" | "asin";
export type CapacityMarket = "US" | "UK";

export interface AgentCapacity {
  role: CapacityRole;
  market: CapacityMarket;
  active: number;
  total: number;
  target: number;
  perAgentDaily: number;
  workload: number;
  doneLast24h: number;
  enough: boolean;
}

export const CAPACITY_ROLES: readonly CapacityRole[] = ["stock", "product", "asin"];
export const CAPACITY_MARKETS: readonly CapacityMarket[] = ["US", "UK"];
/** Ölçüm için yeterli veri yokken bir eklentinin günlük iş sayısı (insan hızı: ~1500-1700 sayfa). */
export const DEFAULT_PER_AGENT_DAILY = 1500;
/** Ölçülen değer bu aralığın dışına taşarsa kırpılır (tek garip eklenti hesabı bozmasın). */
export const MIN_PER_AGENT_DAILY = 300;
export const MAX_PER_AGENT_DAILY = 4000;
/** En az bu kadar eklentiden ölçüm alınabiliyorsa ölçülen hız kullanılır. */
const MIN_SAMPLES = 2;
const DAY_MS = 86_400_000;

export interface AgentSample {
  liveness: AgentLiveness;
  /** Bugünkü (UTC günü) iş sayısı — gün değiştiyse 0 olarak verilmeli. */
  todayCount: number;
  totalCount: number;
  createdAt: Date;
}

/** Tek eklentinin günlük hızı; ölçülemiyorsa null. Eskiler: toplam/yaş, yeniler: bugünkü iş / günün geçen kısmı. */
export function agentDailyRate(a: AgentSample, now: Date): number | null {
  const ageDays = (now.getTime() - a.createdAt.getTime()) / DAY_MS;
  if (ageDays >= 2 && a.totalCount >= 100) return a.totalCount / ageDays;
  const sinceUtcMidnight = now.getTime() - Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const dayFraction = sinceUtcMidnight / DAY_MS;
  if (dayFraction >= 0.25 && a.todayCount >= 30) return a.todayCount / dayFraction;
  return null;
}

function median(sorted: number[]): number {
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Çalışan eklentilerin en yoğun yarısının hız medyanı; veri azsa DEFAULT_PER_AGENT_DAILY. */
export function estimatePerAgentDaily(agents: AgentSample[], now: Date): number {
  const rates = agents
    .filter((a) => a.liveness === "working" || a.liveness === "late")
    .map((a) => agentDailyRate(a, now))
    .filter((r): r is number => r !== null)
    .sort((x, y) => y - x);
  if (rates.length < MIN_SAMPLES) return DEFAULT_PER_AGENT_DAILY;
  const busiest = rates.slice(0, Math.ceil(rates.length / 2)).reverse();
  const measured = Math.round(median(busiest));
  return Math.min(MAX_PER_AGENT_DAILY, Math.max(MIN_PER_AGENT_DAILY, measured));
}

export interface CapacityInput {
  role: CapacityRole;
  market: CapacityMarket;
  agents: AgentSample[];
  workload: number;
  now: Date;
}

export function computeCapacity({ role, market, agents, workload, now }: CapacityInput): AgentCapacity {
  const active = agents.filter((a) => isActiveLiveness(a.liveness)).length;
  const perAgentDaily = estimatePerAgentDaily(agents, now);
  const safeWorkload = Math.max(0, Math.floor(workload));
  // ASIN toplayıcı: bekleyen arama varsa 1 eklenti yeter; stok/ürün: iş yükü ÷ günlük hız, işi varsa en az 1
  const target = safeWorkload === 0 ? 0 : role === "asin" ? 1 : Math.max(1, Math.ceil(safeWorkload / perAgentDaily));
  return {
    role,
    market,
    active,
    total: agents.length,
    target,
    perAgentDaily,
    workload: safeWorkload,
    doneLast24h: agents.reduce((s, a) => s + a.todayCount, 0),
    enough: active >= target,
  };
}

/** Stok kontrolüne giren ürün: eBay'de yayında / yayına hazır ürünler (leaseStockBatch ile aynı kural). */
const TRACKABLE: Prisma.ProductWhereInput = {
  listings: { some: { OR: [{ ebayListingId: { not: null }, status: { not: "ended" } }, { status: "active" }, { status: "paused", lastEbayError: null }] } },
  NOT: { status: "paused", pauseReason: "manual" },
};

const utcDay = (d: Date) => d.toISOString().slice(0, 10);

export interface AgentRowLite {
  id: string;
  name: string;
  role: string;
  market: string;
  status: string;
  serverId: string | null;
  vds: string | null;
  keyHint: string;
  version: string | null;
  lastSeenAt: Date | null;
  restUntil: Date | null;
  lastError: string | null;
  todayCount: number;
  countDay: string | null;
  totalCount: number;
  createdAt: Date;
}

/** En fazla 500 eklenti (ölçek sınırı) — bugünkü sayı gün değiştiyse 0 sayılır. */
export async function loadAgentRows(): Promise<AgentRowLite[]> {
  return prisma.scannerAgent.findMany({
    orderBy: [{ createdAt: "asc" }],
    take: 500,
    select: {
      id: true, name: true, role: true, market: true, status: true, serverId: true, vds: true, keyHint: true, version: true,
      lastSeenAt: true, restUntil: true, lastError: true, todayCount: true, countDay: true, totalCount: true, createdAt: true,
    },
  });
}

export function sampleOf(a: AgentRowLite, now: Date): AgentSample {
  return {
    liveness: agentLiveness(a, now),
    todayCount: a.countDay === utcDay(now) ? a.todayCount : 0,
    totalCount: a.totalCount,
    createdAt: a.createdAt,
  };
}

async function workloadByMarket(now: Date): Promise<Record<CapacityRole, Record<CapacityMarket, number>>> {
  const since = new Date(now.getTime() - DAY_MS);
  const [stockUS, stockUK, pending, doneRecent] = await Promise.all([
    prisma.product.count({ where: { AND: [TRACKABLE, { amazonMarket: "US" }] } }),
    prisma.product.count({ where: { AND: [TRACKABLE, { amazonMarket: "UK" }] } }),
    prisma.scanRequest.groupBy({ by: ["kind", "market"], where: { status: { in: ["pending", "leased"] } }, _count: { _all: true } }),
    prisma.scanRequest.groupBy({ by: ["kind", "market"], where: { status: "done", doneAt: { gte: since } }, _count: { _all: true } }),
  ]);
  const count = (rows: { kind: string; market: string; _count: { _all: number } }[], kind: string, market: string) =>
    rows.find((r) => r.kind === kind && r.market === market)?._count._all ?? 0;
  const out: Record<CapacityRole, Record<CapacityMarket, number>> = {
    stock: { US: stockUS, UK: stockUK },
    // Ürün verisi: bekleyen + son 24 saatte biten (günlük akış)
    product: { US: 0, UK: 0 },
    // ASIN toplayıcı: yalnız bekleyen anahtar kelime araması
    asin: { US: 0, UK: 0 },
  };
  for (const m of CAPACITY_MARKETS) {
    out.product[m] = count(pending, "product", m) + count(doneRecent, "product", m);
    out.asin[m] = count(pending, "keyword", m);
  }
  return out;
}

export function buildCapacities(rows: AgentRowLite[], workload: Record<CapacityRole, Record<CapacityMarket, number>>, now: Date): AgentCapacity[] {
  return CAPACITY_ROLES.flatMap((role) =>
    CAPACITY_MARKETS.map((market) =>
      computeCapacity({
        role,
        market,
        agents: rows.filter((r) => r.role === role && r.market === market).map((r) => sampleOf(r, now)),
        workload: workload[role][market],
        now,
      })
    )
  );
}

export async function getAgentCapacity(): Promise<AgentCapacity[]> {
  const now = new Date();
  const [rows, workload] = await Promise.all([loadAgentRows(), workloadByMarket(now)]);
  return buildCapacities(rows, workload, now);
}

/** Kapasite + eklenti satırlarını TEK seferde ver (liste ekranı iki kere sorgulamasın). */
export async function getCapacityWithAgents(): Promise<{ rows: AgentRowLite[]; capacity: AgentCapacity[]; now: Date }> {
  const now = new Date();
  const [rows, workload] = await Promise.all([loadAgentRows(), workloadByMarket(now)]);
  return { rows, capacity: buildCapacities(rows, workload, now), now };
}
