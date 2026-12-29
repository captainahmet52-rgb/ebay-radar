// ops-watch worker — "watch" (10 dk): bot/eklenti nöbeti + bilgi bildirimleri;
// "summary" (her akşam): sahibe günün özeti; "limits" (her gün): eBay satış limiti yenileme;
// "setup-retry" (30 dk): eksik mağaza kurulumunu (politika/konum) tamamlama;
// "reauth-reminder" (her gün): bağlantısı kopuk mağazanın sahibine hatırlatma;
// "auto-offers" (2 saatte bir): ürünü takibe alan alıcıya indirim teklifi;
// Depoyu yalnız Radar besler (POST /api/depot/intake); depot-seed işi kaldırıldı. Ayrıntı: src/lib/ops/watch.ts
import { Worker, Job } from "bullmq";
import type { ConnectionOptions } from "bullmq";
import { runOpsWatch, sendDailySummary } from "@/lib/ops/watch";
import { refreshAllAccountLimits } from "@/lib/ebay/selling-limits";
import { retryIncompleteSellerSetups, syncAllReturnPolicies } from "@/lib/ebay/setup-retry";
import { cleanupOldListingEvents } from "@/lib/listing-events";
import { sendAllAutoOffers } from "@/lib/ebay/auto-offers";
import { remindDisconnectedStores } from "@/lib/store-disconnect-notify";
import type { OpsWatchJobData } from "@/lib/queues";

export async function processOpsWatch(job: Job<OpsWatchJobData>): Promise<void> {
  if (job.name === "summary") {
    await sendDailySummary();
    return;
  }
  if (job.name === "limits") {
    // Günlük: tüm aktif mağazaların eBay satış limiti + önerilen yükleme planı
    const r = await refreshAllAccountLimits();
    await job.log(`limitler yenilendi: ${r.refreshed}/${r.total} (başarısız ${r.failed})`);
    // Aynı günlük işte: Lean iade politikası ücretsiz iadeye (bir kez; sürüm işaretli) — hata limit yenilemeyi bozmaz
    try {
      const rp = await syncAllReturnPolicies();
      await job.log(`iade politikası: kontrol ${rp.checked}, güncellenen ${rp.updated}, zaten uygun ${rp.ok}, politikası yok ${rp.missing}, başarısız ${rp.failed}`);
    } catch (err) {
      await job.log(`iade politikası eşitlenemedi: ${err instanceof Error ? err.message : String(err)}`);
    }
    return;
  }
  if (job.name === "events-cleanup") {
    // Günlük: 90 günden eski ilan olayları (Stok & Fiyat günlüğü) parça parça silinir
    const deleted = await cleanupOldListingEvents();
    await job.log(`eski ilan olayları silindi: ${deleted}`);
    return;
  }
  if (job.name === "depot-seed") {
    await job.log("depot-seed kaldırıldı: depoya yalnız Radar ürün ekler (/api/depot/intake)");
    return;
  }
  if (job.name === "setup-retry") {
    // 30 dk'da bir (+ bağlamadan 10 dk sonra): politikası/konumu eksik aktif mağazaları tamamla
    const r = await retryIncompleteSellerSetups();
    await job.log(`kurulum tekrar: kontrol ${r.checked}, tamamlanan ${r.fixed}, başarısız ${r.failed}`);
    return;
  }
  if (job.name === "reauth-reminder") {
    const r = await remindDisconnectedStores();
    await job.log(`kopuk mağaza hatırlatması: ${r.sent}/${r.total} ulaştı`);
    return;
  }
  if (job.name === "auto-offers") {
    for (const line of await sendAllAutoOffers()) await job.log(line);
    return;
  }
  const errors = await runOpsWatch();
  if (errors.length) await job.log(`hatalar: ${errors.join(" | ")}`);
}

export function createOpsWatchWorker(connection: ConnectionOptions): Worker {
  const worker = new Worker<OpsWatchJobData>("ops-watch", processOpsWatch, { connection, concurrency: 1 });
  worker.on("failed", (job, err) => console.error(`[ops-watch] ✗ ${job?.name} | ${err.message}`));
  worker.on("error", (err) => console.error("[ops-watch] Worker hatası:", err));
  return worker;
}
