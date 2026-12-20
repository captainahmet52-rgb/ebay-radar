// Prime Deposu sınıflandırması: DepotProduct.isPrime null olan ürünler için Prime bilgisini bulur.
//   1) Son 24 saatte tamamlanmış ürün taraması varsa onun Prime değerini kullan (beklemeden),
//   2) yoksa eklentinin ürün tarama kuyruğuna (ScanRequest "product") ekle.
// Yalnız eklentinin desteklediği pazarlar (US/UK) sorulur. Toplu: ASIN'ler parçalanır, N+1 yok.
// Depo ülke bazlıdır: girdi (asin, pazar) çiftidir, tüm sorgular pazarla daraltılır.
import { prisma } from "@/lib/prisma";
import { chunk, DB_CHUNK } from "@/lib/batch";
import { SCANNER_MARKETS } from "@/lib/scanner/agents";
import { enqueueRequests, primeFromProductResult } from "@/lib/scanner/requests";

const FRESH_MS = 24 * 3600_000;

export async function classifyDepotPrime(items: { asin: string; market: string }[]): Promise<{ resolved: number; queued: number }> {
  let resolved = 0;
  let queued = 0;
  for (const market of SCANNER_MARKETS) {
    const asins = [...new Set(items.filter((i) => i.market === market).map((i) => i.asin))];
    for (const part of chunk(asins, DB_CHUNK)) {
      const rows = await prisma.depotProduct.findMany({
        where: { asin: { in: part }, amazonMarket: market, isPrime: null },
        select: { asin: true },
      });
      const unknown = rows.map((r) => r.asin);
      if (unknown.length === 0) continue;

      const fresh = await prisma.scanRequest.findMany({
        where: { kind: "product", market, value: { in: unknown }, status: "done", doneAt: { gte: new Date(Date.now() - FRESH_MS) } },
        select: { value: true, result: true },
      });
      const byFlag: Record<"true" | "false", string[]> = { true: [], false: [] };
      const known = new Set<string>();
      for (const f of fresh) {
        const isPrime = primeFromProductResult(f.result);
        if (isPrime === null) continue;
        byFlag[String(isPrime) as "true" | "false"].push(f.value);
        known.add(f.value);
      }
      for (const flag of ["true", "false"] as const) {
        if (byFlag[flag].length === 0) continue;
        const res = await prisma.depotProduct.updateMany({
          where: { asin: { in: byFlag[flag] }, amazonMarket: market, isPrime: null },
          data: { isPrime: flag === "true" },
        });
        resolved += res.count;
      }
      const toQueue = unknown.filter((a) => !known.has(a));
      if (toQueue.length > 0) queued += (await enqueueRequests("product", market, toQueue, "depot")).queued;
    }
  }
  return { resolved, queued };
}
