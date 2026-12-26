import { prisma } from "@/lib/prisma";
import { chunk, DB_CHUNK } from "@/lib/batch";
import { deliveryDaysFromResult } from "@/lib/scanner/delivery-days";

async function main() {
  const write = process.argv.includes("--yaz");
  let updated = 0;
  const products = await prisma.depotProduct.findMany({
    where: { status: "active", deliveryDays: null },
    select: { asin: true, amazonMarket: true },
  });
  for (const part of chunk(products, DB_CHUNK)) {
    const rows = await prisma.scanRequest.findMany({
      where: { kind: "product", status: "done", OR: part.map((p) => ({ value: p.asin, market: p.amazonMarket })) },
      orderBy: { doneAt: "desc" },
      select: { value: true, market: true, result: true, doneAt: true },
    });
    const latest = new Map<string, (typeof rows)[number]>();
    for (const row of rows) {
      const key = `${row.market}:${row.value}`;
      if (!latest.has(key)) latest.set(key, row);
    }
    for (const p of part) {
      const row = latest.get(`${p.amazonMarket}:${p.asin}`);
      if (!row) continue;
      const days = deliveryDaysFromResult(row.result, p.asin, row.doneAt ?? new Date());
      if (days === undefined || days === null) continue;
      updated++;
      if (write) await prisma.depotProduct.updateMany({ where: { asin: p.asin, amazonMarket: p.amazonMarket, status: "active", deliveryDays: null }, data: { deliveryDays: days } });
    }
  }
  console.log(`${write ? "Yazılan" : "Yazılabilir (kuru çalışma)"} kayıt: ${updated}`);
}

main().catch((error) => { console.error("Teslimat günleri doldurulamadı:", error); process.exitCode = 1; }).finally(() => prisma.$disconnect());
