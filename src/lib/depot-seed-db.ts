// Eklenti aramalarından depo doldurma — veritabanı katmanı (seçim mantığı: depot-seed.ts).
import { prisma } from "@/lib/prisma";
import { chunk, DB_CHUNK } from "@/lib/batch";
import { BUILTIN_VERO_BRANDS } from "@/lib/ebay/vero";
import {
  SEED_MAX_SCAN_ROWS,
  collectEligible,
  selectSeedProducts,
  toDepotCreateData,
  toSample,
  type SeedBrandList,
  type SeedScanRow,
  type SeedSelection,
} from "@/lib/depot-seed";

export interface SeedPlan extends SeedSelection {
  sample: ReturnType<typeof toSample>;
}

async function loadScanRows(): Promise<SeedScanRow[]> {
  return prisma.scanRequest.findMany({
    where: { kind: "keyword", status: "done" },
    orderBy: { doneAt: "desc" },
    take: SEED_MAX_SCAN_ROWS,
    select: { value: true, market: true, result: true },
  });
}

async function loadExistingAsins(asins: readonly string[]): Promise<Set<string>> {
  const existing = new Set<string>();
  for (const part of chunk(asins, DB_CHUNK)) {
    const rows = await prisma.depotProduct.findMany({ where: { asin: { in: part } }, select: { asin: true } });
    for (const r of rows) existing.add(r.asin);
  }
  return existing;
}

async function loadBrands(): Promise<SeedBrandList> {
  const extra = await prisma.blockedBrand.findMany({ select: { name: true } });
  return [...BUILTIN_VERO_BRANDS, ...extra.map((e) => ({ name: e.name, titleMatch: true }))];
}

export async function planSeed(limit: number | undefined): Promise<SeedPlan> {
  const rows = await loadScanRows();
  const { eligible } = collectEligible(rows);
  const [existingAsins, brands] = await Promise.all([
    loadExistingAsins(eligible.map((c) => c.asin)),
    loadBrands(),
  ]);
  const selection = selectSeedProducts(rows, { existingAsins, brands, limit });
  return { ...selection, sample: toSample(selection.selected) };
}

export async function applySeed(limit: number | undefined): Promise<SeedPlan & { created: number }> {
  const plan = await planSeed(limit);
  let created = 0;
  for (const part of chunk(plan.selected, DB_CHUNK)) {
    const res = await prisma.depotProduct.createMany({
      data: part.map(toDepotCreateData),
      skipDuplicates: true,
    });
    created += res.count;
  }
  return { ...plan, created };
}
