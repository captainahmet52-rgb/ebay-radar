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
  /** Hesapta kullanılan eklenti başı günlük hız: ölçülebildiyse ölçülen, değilse kuramsal. */
  perAgentDaily: number;
  workload: number;
  doneLast24h: number;
  enough: boolean;
  /** Ölçülen eklenti başı günlük hız; ölçülemiyorsa null (eklenti yeni / az iş yapmış). */
  measuredPerAgentDaily: number | null;
  /** Kuyrukta bekleyen iş (ASIN: kelime, Ürün verisi: ürün; bekleyen + kiradaki). Stok kontrolde 0. */
  backlog: number;
  /** Kuyruk bu hızla kaç günde biter; kuyruk yoksa 0, çalışan eklenti yoksa null. */
  backlogDays: number | null;
  /** perAgentDaily ölçümden mi geldi? (false = kuramsal tahmin) */
  measured: boolean;
  /** Ölçülen hıza göre iş yetişmiyor: kuyruk BACKLOG_CLEAR_DAYS'ten uzun sürer ya da stok günde 1 kez bakılamaz. */
  slow: boolean;
  /** Chrome zamanlayıcıları kısılan (yavaşlatılan) açık eklenti sayısı. */
  throttled: number;
}

export const CAPACITY_ROLES: readonly CapacityRole[] = ["stock", "product", "asin"];
export const CAPACITY_MARKETS: readonly CapacityMarket[] = ["US", "UK"];
/** Ölçüm için yeterli veri yokken bir eklentinin günlük iş sayısı (insan hızı: ~1500-1700 sayfa). */
export const DEFAULT_PER_AGENT_DAILY = 1500;
/**
 * Kuramsal günlük hız (rol başına). ASIN toplayıcı kelime başına birkaç sayfa gezer ve her 4 kelimede 5-10 dk mola verir
 * (heartbeat PACE.asin) → ürün sayfası okuyan rollerden çok daha yavaş; ~150 kelime/gün varsayılır (ölçülene kadar tahmin).
 */
export const THEORETICAL_DAILY: Record<CapacityRole, number> = { stock: DEFAULT_PER_AGENT_DAILY, product: DEFAULT_PER_AGENT_DAILY, asin: 150 };
/** Ölçülen hız bu değeri aşarsa kırpılır (tek garip eklenti hesabı bozmasın). */
export const MAX_PER_AGENT_DAILY = 4000;
/** Kuyruk (ASIN / ürün verisi) en geç bu kadar günde bitsin diye eklenti sayısı hesaplanır. */
export const BACKLOG_CLEAR_DAYS = 2;
/** Bundan genç eklenti ya da bundan az iş yapmış eklenti ölçüme girmez → kuramsal hız kullanılır. */
export const MIN_AGENT_AGE_MS = 6 * 3_600_000;
export const MIN_ITEMS_FOR_RATE = 5;
const DAY_MS = 86_400_000;

export interface AgentSample {
  liveness: AgentLiveness;
  /** Bugünkü (UTC günü) iş sayısı — gün değiştiyse 0 olarak verilmeli. */
  todayCount: number;
  totalCount: number;
  createdAt: Date;
  /** Chrome bu eklentinin zamanlayıcılarını yavaşlatıyor (son nabızda bildirildi). */
  throttled?: boolean;
}

/**
 * Tek eklentinin ölçülen günlük hızı; ölçülemiyorsa null.
 * 6 saatten genç eklenti → null. UTC gününün en az 6 saati geçtiyse bugünkü iş / günün geçen kısmı (güncel hız);
 * değilse ya da bugün 5'ten az iş varsa ömür boyu toplam / yaş. 5'ten az iş → null (kuramsala düş).
 */
export function agentDailyRate(a: AgentSample, now: Date): number | null {
  const ageMs = now.getTime() - a.createdAt.getTime();
  if (ageMs < MIN_AGENT_AGE_MS) return null;
  const sinceUtcMidnight = now.getTime() - Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const todayWindow = Math.min(sinceUtcMidnight, ageMs);
  if (todayWindow >= MIN_AGENT_AGE_MS && a.todayCount >= MIN_ITEMS_FOR_RATE) return a.todayCount / (todayWindow / DAY_MS);
  if (a.totalCount >= MIN_ITEMS_FOR_RATE) return a.totalCount / (ageMs / DAY_MS);
  return null;
}

export interface SpeedEstimate {
  /** Hesapta kullanılacak eklenti başı günlük hız. */
  perAgentDaily: number;
  /** Ölçülen ortalama hız; ölçüm yoksa null. */
  measuredPerAgentDaily: number | null;
  measured: boolean;
}

/** Çalışan (açık) eklentilerin ölçülen hızlarının ortalaması; ölçüm yoksa rolün kuramsal hızı. */
export function estimateSpeed(role: CapacityRole, agents: AgentSample[], now: Date): SpeedEstimate {
  const rates = agents
    .filter((a) => a.liveness === "working" || a.liveness === "late")
    .map((a) => agentDailyRate(a, now))
    .filter((r): r is number => r !== null);
  if (rates.length === 0) return { perAgentDaily: THEORETICAL_DAILY[role], measuredPerAgentDaily: null, measured: false };
  const mean = rates.reduce((s, r) => s + r, 0) / rates.length;
  const measuredValue = Math.min(MAX_PER_AGENT_DAILY, Math.max(1, Math.round(mean)));
  return { perAgentDaily: measuredValue, measuredPerAgentDaily: measuredValue, measured: true };
}

export interface CapacityInput {
  role: CapacityRole;
  market: CapacityMarket;
  agents: AgentSample[];
  workload: number;
  /** Kuyruktaki iş (bekleyen + kiradaki). Verilmezse: stok → 0, diğerleri → workload. */
  backlog?: number;
  now: Date;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export function computeCapacity({ role, market, agents, workload, backlog, now }: CapacityInput): AgentCapacity {
  const active = agents.filter((a) => isActiveLiveness(a.liveness)).length;
  const speed = estimateSpeed(role, agents, now);
  const { perAgentDaily } = speed;
  const safeWorkload = Math.max(0, Math.floor(workload));
  const safeBacklog = role === "stock" ? 0 : Math.max(0, Math.floor(backlog ?? workload));
  // Stok: her ürüne günde 1 bakış. ASIN / ürün verisi: kuyruk BACKLOG_CLEAR_DAYS günde bitsin. İşi varsa en az 1 eklenti.
  const needed = role === "stock" ? safeWorkload / perAgentDaily : safeBacklog / (perAgentDaily * BACKLOG_CLEAR_DAYS);
  const hasWork = role === "stock" ? safeWorkload > 0 : safeBacklog > 0;
  const target = hasWork ? Math.max(1, Math.ceil(needed)) : 0;
  const totalDaily = active * perAgentDaily;
  const backlogDays = safeBacklog === 0 ? 0 : active === 0 ? null : round1(safeBacklog / Math.max(1, totalDaily));
  const slow =
    speed.measured && (role === "stock" ? safeWorkload > 0 && totalDaily < safeWorkload : backlogDays !== null && backlogDays > BACKLOG_CLEAR_DAYS);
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
    measuredPerAgentDaily: speed.measuredPerAgentDaily,
    backlog: safeBacklog,
    backlogDays,
    measured: speed.measured,
    slow,
    throttled: agents.filter((a) => a.throttled && (a.liveness === "working" || a.liveness === "late")).length,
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
  throttled: boolean;
}

/** En fazla 500 eklenti (ölçek sınırı) — bugünkü sayı gün değiştiyse 0 sayılır. */
export async function loadAgentRows(): Promise<AgentRowLite[]> {
  return prisma.scannerAgent.findMany({
    orderBy: [{ createdAt: "asc" }],
    take: 500,
    select: {
      id: true, name: true, role: true, market: true, status: true, serverId: true, vds: true, keyHint: true, version: true,
      lastSeenAt: true, restUntil: true, lastError: true, todayCount: true, countDay: true, totalCount: true, createdAt: true, throttled: true,
    },
  });
}

export function sampleOf(a: AgentRowLite, now: Date): AgentSample {
  return {
    liveness: agentLiveness(a, now),
    todayCount: a.countDay === utcDay(now) ? a.todayCount : 0,
    totalCount: a.totalCount,
    createdAt: a.createdAt,
    throttled: a.throttled,
  };
}

export interface MarketLoad {
  /** Günlük iş yükü (stok: takipteki ürün; ürün verisi: bekleyen + son 24 sa biten; ASIN: bekleyen kelime). */
  workload: number;
  /** Kuyrukta bekleyen + kiradaki iş (stok için 0). */
  backlog: number;
}
export type WorkloadMap = Record<CapacityRole, Record<CapacityMarket, MarketLoad>>;

export async function workloadByMarket(now: Date): Promise<WorkloadMap> {
  const since = new Date(now.getTime() - DAY_MS);
  const [stockUS, stockUK, pending, doneRecent] = await Promise.all([
    prisma.product.count({ where: { AND: [TRACKABLE, { amazonMarket: "US" }] } }),
    prisma.product.count({ where: { AND: [TRACKABLE, { amazonMarket: "UK" }] } }),
    prisma.scanRequest.groupBy({ by: ["kind", "market"], where: { status: { in: ["pending", "leased"] } }, _count: { _all: true } }),
    prisma.scanRequest.groupBy({ by: ["kind", "market"], where: { status: "done", doneAt: { gte: since } }, _count: { _all: true } }),
  ]);
  const count = (rows: { kind: string; market: string; _count: { _all: number } }[], kind: string, market: string) =>
    rows.find((r) => r.kind === kind && r.market === market)?._count._all ?? 0;
  const stock = { US: stockUS, UK: stockUK };
  const load = (workload: number, backlog: number): MarketLoad => ({ workload, backlog });
  const at = (m: CapacityMarket) => ({
    stock: load(stock[m], 0),
    // Ürün verisi: iş yükü = bekleyen + son 24 saatte biten (günlük akış); kuyruk = bekleyen
    product: load(count(pending, "product", m) + count(doneRecent, "product", m), count(pending, "product", m)),
    // ASIN toplayıcı: yalnız bekleyen anahtar kelime araması
    asin: load(count(pending, "keyword", m), count(pending, "keyword", m)),
  });
  const us = at("US");
  const uk = at("UK");
  return {
    stock: { US: us.stock, UK: uk.stock },
    product: { US: us.product, UK: uk.product },
    asin: { US: us.asin, UK: uk.asin },
  };
}

export function buildCapacities(rows: AgentRowLite[], workload: WorkloadMap, now: Date): AgentCapacity[] {
  return CAPACITY_ROLES.flatMap((role) =>
    CAPACITY_MARKETS.map((market) =>
      computeCapacity({
        role,
        market,
        agents: rows.filter((r) => r.role === role && r.market === market).map((r) => sampleOf(r, now)),
        workload: workload[role][market].workload,
        backlog: workload[role][market].backlog,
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
