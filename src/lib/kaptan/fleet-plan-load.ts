// Filo planı girdileri: mevcut kapasite satırlarından (rol × site) toplam alır + "kelime başına ürün işi" oranını DB'den ölçer.
// Yeni ağır sorgu yok: kapasite zaten yüklü; ölçüm için yalnız iki count.

import { prisma } from "@/lib/prisma";
import { CAPACITY_ROLES, estimateSpeed, sampleOf, type AgentCapacity, type AgentRowLite, type CapacityRole } from "@/lib/kaptan/capacity";
import { computeFleetPlan, deriveProductsPerKeyword, type FleetPlanResult, type RoleNumbers } from "@/lib/kaptan/fleet-plan";

/** Oran son bu kadar günlük veriden ölçülür. */
export const RATIO_WINDOW_DAYS = 7;
const DAY_MS = 86_400_000;

export interface RatioSample {
  productsCreated: number;
  keywordsDone: number;
  /** Son 7 günde depoya giren ürün sayısı (günlük ortalama için). */
  depotCreated?: number;
}

/** Son 7 günde açılan ürün-sayfası istekleri ve bitirilen anahtar kelimeler (iki count, indeksli). */
export async function loadRatioSample(now: Date): Promise<RatioSample> {
  const since = new Date(now.getTime() - RATIO_WINDOW_DAYS * DAY_MS);
  const [productsCreated, keywordsDone, depotCreated] = await Promise.all([
    prisma.scanRequest.count({ where: { kind: "product", createdAt: { gte: since } } }),
    prisma.scanRequest.count({ where: { kind: "keyword", status: "done", doneAt: { gte: since } } }),
    prisma.depotProduct.count({ where: { createdAt: { gte: since } } }),
  ]);
  return { productsCreated, keywordsDone, depotCreated };
}

const sumRole = (capacities: AgentCapacity[], role: CapacityRole, pick: (c: AgentCapacity) => number): number =>
  capacities.filter((c) => c.role === role).reduce((s, c) => s + pick(c), 0);

const perRole = (capacities: AgentCapacity[], pick: (c: AgentCapacity) => number): RoleNumbers => ({
  stock: sumRole(capacities, "stock", pick),
  product: sumRole(capacities, "product", pick),
  asin: sumRole(capacities, "asin", pick),
});

/** Saf: kapasite satırları + eklenti satırları + ölçüm örneği → filo planı. */
export function buildFleetPlan(rows: AgentRowLite[], capacities: AgentCapacity[], sample: RatioSample, now: Date): FleetPlanResult {
  // Hız rol bazında (US + UK eklentileri birlikte) ölçülür: ölçüm yoksa estimateSpeed kuramsal hızı verir
  const speed = Object.fromEntries(
    CAPACITY_ROLES.map((role) => [role, estimateSpeed(role, rows.filter((r) => r.role === role).map((r) => sampleOf(r, now)), now).perAgentDaily])
  ) as Record<CapacityRole, number>;
  const ratio = deriveProductsPerKeyword(sample);
  return computeFleetPlan({
    speed,
    workload: perRole(capacities, (c) => c.workload),
    backlog: perRole(capacities, (c) => c.backlog),
    active: perRole(capacities, (c) => c.active),
    productsPerKeyword: ratio.value,
    productsPerKeywordMeasured: ratio.measured,
    depotIntakePerDay: sample.depotCreated === undefined ? null : sample.depotCreated / RATIO_WINDOW_DAYS,
  });
}

export async function getFleetPlan(rows: AgentRowLite[], capacities: AgentCapacity[], now: Date): Promise<FleetPlanResult> {
  const sample = await loadRatioSample(now);
  return buildFleetPlan(rows, capacities, sample, now);
}
