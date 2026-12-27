// Worker process entry point
// Çalıştırma: tsx worker/index.ts
// veya: node -r tsconfig-paths/register -r ts-node/register worker/index.ts
import "dotenv/config";

import { Worker } from "bullmq";
import { connection } from "@/lib/queues";
import { createPollProductWorker } from "./jobs/poll-product";
import { createVerifyOrderWorker } from "./jobs/verify-order";
import { createPollOrdersWorker } from "./jobs/poll-orders";
import { createUpdateListingWorker } from "./jobs/update-listing";
// amazon-radar-scan + amazon-depot-watchdog KALDIRILDI — keşif Radar projesine taşındı.
import { createAmazonAutoUploadWorker } from "./jobs/amazon-auto-upload";
import { createAmazonPollProductWorker } from "./jobs/amazon-poll-product";
import { createAmazonUpdateListingWorker } from "./jobs/amazon-update-listing";
import { createShopifyUpdateListingWorker } from "./jobs/shopify-update-listing";
import { createShopifyPollOrdersWorker } from "./jobs/shopify-poll-orders";
import { createShopifyStockIssuesWorker } from "./jobs/shopify-stock-issues";
import { createCjSuppliersWorker } from "./jobs/cj-suppliers";
import { createShopifyAutoFulfillWorker } from "./jobs/shopify-auto-fulfill";
import { createShopifyAutoUploadWorker } from "./jobs/shopify-auto-upload";
import { createMetaPollCampaignsWorker } from "./jobs/meta-poll-campaigns";
import { createDispatchAmazonPollsWorker } from "./jobs/amazon-dispatch-polls";
import { createAmazonPollOrdersWorker } from "./jobs/amazon-poll-orders";
import { createAmazonVerifyOrderWorker } from "./jobs/amazon-verify-order";
import { createAmazonFulfillOrderWorker } from "./jobs/amazon-fulfill-order";
import { createAmazonTrackingSyncWorker } from "./jobs/amazon-tracking-sync";
import { createDistributeProductsWorker } from "./jobs/distribute-products";
import { createRefreshTokensWorker } from "./jobs/refresh-tokens";
import { createDispatchPollsWorker } from "./jobs/dispatch-polls";
import { createDispatchPollOrdersWorker } from "./jobs/dispatch-poll-orders";
import { createFreezeStoresWorker } from "./jobs/freeze-stores";
import { createFreezeAmazonAccountsWorker } from "./jobs/freeze-amazon-accounts";
import { createPublishListingWorker } from "./jobs/publish-listing";
import { createEbayAutoUploadWorker } from "./jobs/ebay-auto-upload";
import { createRetierProductsWorker } from "./jobs/retier-products";
import { createListingImportWorker } from "./jobs/listing-import";
import { createVerifyImportMatchWorker } from "./jobs/verify-import-match";
import { createEbayMessagesWorker } from "./jobs/ebay-messages";
import { createOpsWatchWorker } from "./jobs/ops-watch";
import { createKaptanWatchWorker } from "./jobs/kaptan-watch";
import { createPartnerWatchWorker } from "./jobs/partner-watch";
import { createEbayCasesWorker } from "./jobs/ebay-cases";
import { createEbayAdsWorker } from "./jobs/ebay-ads";
import { createEbayListingRecheckWorker } from "./jobs/ebay-listing-recheck";
import { createListingHealthWorker } from "./jobs/listing-health";
import { createImportAsinSearchWorker } from "./jobs/import-asin-search";
import { createEtsyPhotoProductWorker } from "./jobs/etsy-photo-product";
import { createEtsyProductionWorker } from "./jobs/etsy-production";
import { attachFailureAlert } from "@/lib/ops/failure-alerts";
import { setupScheduler } from "./scheduler";

// ─── Worker'ları başlat ────────────────────────────────────────────────────────
console.log("[worker] Başlatılıyor...");

const workers: Worker[] = [
  createPollProductWorker(connection),
  createVerifyOrderWorker(connection),
  createPollOrdersWorker(connection),
  createUpdateListingWorker(connection),
  createAmazonAutoUploadWorker(connection),
  createAmazonPollProductWorker(connection),
  createAmazonUpdateListingWorker(connection),
  createShopifyUpdateListingWorker(connection),
  createShopifyPollOrdersWorker(connection),
  createShopifyStockIssuesWorker(connection),
  createCjSuppliersWorker(connection),
  createShopifyAutoFulfillWorker(connection),
  createShopifyAutoUploadWorker(connection),
  createMetaPollCampaignsWorker(connection),
  createDispatchAmazonPollsWorker(connection),
  createAmazonPollOrdersWorker(connection),
  createAmazonVerifyOrderWorker(connection),
  createAmazonFulfillOrderWorker(connection),
  createAmazonTrackingSyncWorker(connection),
  createDistributeProductsWorker(connection),
  createRefreshTokensWorker(connection),
  createDispatchPollsWorker(connection),
  createDispatchPollOrdersWorker(connection),
  createFreezeStoresWorker(connection),
  createFreezeAmazonAccountsWorker(connection),
  createPublishListingWorker(connection),
  createEbayAutoUploadWorker(connection),
  createRetierProductsWorker(connection),
  createListingImportWorker(connection),
  createVerifyImportMatchWorker(connection),
  createEbayMessagesWorker(connection),
  createOpsWatchWorker(connection),
  createKaptanWatchWorker(connection),
  createPartnerWatchWorker(connection),
  createEbayCasesWorker(connection),
  createEbayAdsWorker(connection),
  createEbayListingRecheckWorker(connection),
  createListingHealthWorker(connection),
  createImportAsinSearchWorker(connection),
  createEtsyPhotoProductWorker(connection),
  createEtsyProductionWorker(connection),
];

// Kalıcı başarısız her iş sahibe Telegram'dan (ekip botu) gider; aynı hata 30 dk'da bir.
for (const w of workers) attachFailureAlert(w);

console.log(`[worker] ${workers.length} worker aktif:`);
console.log("  → poll-product           (concurrency: 4)");
console.log("  → verify-order           (concurrency: 4)");
console.log("  → poll-orders            (concurrency: 2)");
console.log("  → update-listing         (concurrency: 4)");
console.log("  → amazon-auto-upload     (concurrency: 2)");
console.log("  → amazon-poll-product    (concurrency: 4)");
console.log("  → amazon-update-listing  (concurrency: 4)");
console.log("  → shopify-update-listing (concurrency: 4)");
console.log("  → shopify-poll-orders    (concurrency: 2)");
console.log("  → meta-poll-campaigns    (concurrency: 1)");
console.log("  → dispatch-amazon-polls  (concurrency: 1)");
console.log("  → amazon-poll-orders     (concurrency: 2)");
console.log("  → amazon-verify-order    (concurrency: 4)");
console.log("  → amazon-fulfill-order   (concurrency: 2)");
console.log("  → amazon-tracking-sync   (concurrency: 1)");
console.log("  → distribute-products    (concurrency: 2)");
console.log("  → refresh-tokens         (concurrency: 2)");
console.log("  → dispatch-polls         (concurrency: 1)");
console.log("  → dispatch-poll-orders   (concurrency: 1)");
console.log("  → ebay-messages          (concurrency: 1)");
console.log("  → kaptan-watch           (concurrency: 1)");
console.log("  → partner-watch          (concurrency: 1)");
console.log("  → ebay-cases             (concurrency: 1)");
console.log("  → ebay-ads               (concurrency: 1)");
console.log("  → listing-health         (concurrency: 1)");
console.log("  → import-asin-search     (concurrency: 1)");
console.log("  → etsy-photo-product     (concurrency: 3)");
console.log("[worker] Hazır. Kuyruk dinleniyor...");

// ─── Repeatable job'ları kur ──────────────────────────────────────────────────
setupScheduler()
  .then(() => {
    console.log("[worker] Scheduler kuruldu.");
  })
  .catch((err: unknown) => {
    const errMsg = err instanceof Error ? err.message : String(err);
    // Scheduler kurulamazsa periyodik tarama (fiyat/stok/sipariş) HİÇ çalışmaz —
    // süreç "sağlıklı" görünüp sessizce işlevsiz kalmasın: çık, Docker
    // (restart: unless-stopped) yeniden başlatır ve kurulum tekrar denenir.
    console.error("[worker] Scheduler kurulamadı — süreç yeniden başlatılacak:", errMsg);
    process.exit(1);
  });

// ─── Graceful shutdown ────────────────────────────────────────────────────────
async function shutdown(signal: string): Promise<void> {
  console.log(`\n[worker] ${signal} alındı — worker'lar kapatılıyor...`);

  const closePromises = workers.map(async (worker) => {
    try {
      // Çalışan job'ların bitmesini bekle, yeni job kabul etme
      await worker.close();
      console.log(`[worker] Worker kapatıldı: ${worker.name}`);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      console.error(`[worker] Worker kapatma hatası (${worker.name}): ${errMsg}`);
    }
  });

  await Promise.allSettled(closePromises);

  // ConnectionOptions bir plain object — quit() metodu yok; worker.close() Redis'i kapatır
  console.log("[worker] Kapatma tamamlandı. Çıkılıyor.");
  process.exit(0);
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

// Yakalanmayan hataları logla — process'i çöktürme
process.on("unhandledRejection", (reason, promise) => {
  console.error("[worker] Yakalanmayan Promise reddi:", promise, "Sebep:", reason);
});

process.on("uncaughtException", (err) => {
  console.error("[worker] Yakalanmayan exception:", err);
  // Kritik hata → güvenli kapatma
  shutdown("uncaughtException").catch(() => process.exit(1));
});
