// Dağıtım worker — depodan kullanıcılara günlük limit kadar ürün dağıt
import { Worker, Job } from "bullmq";
import type { ConnectionOptions } from "bullmq";
import { prisma } from "@/lib/prisma";
import { chunk, DB_CHUNK } from "@/lib/batch";
import { MIN_SOLD_COUNT } from "@/lib/depot-intake";
import type { DistributeProductsJobData } from "@/lib/queues";

async function processDistributeProducts(
  job: Job<DistributeProductsJobData>
): Promise<void> {
  const { userId } = job.data;

  // Hedef kullanıcıları belirle
  const users = userId
    ? await prisma.user.findMany({ where: { id: userId } })
    : await prisma.user.findMany({ where: { plan: { not: "free" } } });

  for (const user of users) {
    // Kullanıcının mevcut dağıtım sayısını hesapla
    const distributedCount = await prisma.productDistribution.count({
      where: { userId: user.id },
    });

    const remaining = user.productLimit - distributedCount;
    if (remaining <= 0) {
      await job.log(`Kullanıcı ${user.id} limiti dolu (${user.productLimit})`);
      continue;
    }

    // Günlük dağıtım: aylık limiti 30'a böl (en az 1)
    const dailyQuota = Math.max(1, Math.ceil(user.productLimit / 30));
    const toDistribute = Math.min(dailyQuota, remaining);

    // MÜNHASIRLIK: bir ürün YALNIZ BİR mağazaya gider — daha önce HERHANGİ
    // bir kullanıcıya dağıtılmış ürün havuzdan düşer (none: {} = hiç dağıtım yok).
    // SIRA (P5 para motoru): önce en yüksek rankScore (kâr × talep × rekabetçilik),
    // eşitlikte en yeni. Böylece kullanıcı önce EN ÇOK SATAN + EN KÂRLI ürünleri alır.
    const availableProducts = await prisma.depotProduct.findMany({
      where: {
        status: "active",
        // Depo ülke bazlıdır: kullanıcıya yalnız kendi kaynak pazarının ürünü verilir
        amazonMarket: user.uploadSourceMarket,
        soldCount: { gte: MIN_SOLD_COUNT }, // yalnız satışı kanıtlı ürün dağıtılır
        amazonPrice: { not: null, gte: 15 },
        distributions: {
          none: {},
        },
      },
      take: toDistribute,
      orderBy: [{ rankScore: "desc" }, { createdAt: "desc" }],
    });

    if (availableProducts.length === 0) {
      await job.log(`Kullanıcı ${user.id} için depoda ürün kalmadı`);
      continue;
    }

    // Tek tek create (N round-trip + biri unique çakışırsa TÜM job düşer) yerine
    // parçalı createMany. @@unique([userId,depotProductId]) + skipDuplicates →
    // concurrency>1 yarışında aynı ürün iki kullanıcıya yazılmaya kalkarsa çökmez,
    // sessizce atlanır (münhasırlık korunur).
    for (const part of chunk(availableProducts, DB_CHUNK)) {
      await prisma.productDistribution.createMany({
        data: part.map((product) => ({ userId: user.id, depotProductId: product.id })),
        skipDuplicates: true,
      });
    }

    await job.log(`Kullanıcı ${user.id}: ${availableProducts.length} ürün dağıtıldı`);
  }
}

export function createDistributeProductsWorker(connection: ConnectionOptions): Worker {
  const worker = new Worker<DistributeProductsJobData>(
    "distribute-products",
    processDistributeProducts,
    { connection, concurrency: 2 }
  );

  worker.on("completed", job => {
    console.log(`[distribute] ✓ ${job.id}`);
  });
  worker.on("failed", (job, err) => {
    console.error(`[distribute] ✗ ${job?.id} | ${err.message}`);
  });
  worker.on("error", err => console.error("[distribute] worker hatası:", err));

  return worker;
}
