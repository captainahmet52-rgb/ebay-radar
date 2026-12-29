// Scheduler — BullMQ repeatable job'larını kurar.
// Worker başlayınca setupScheduler() bir kez çağrılır.
//
// Kurulan repeatable job'lar:
//   dispatch-polls        → her 5 dakikada bir (bayat-veri koruması)
//   dispatch-amazon-polls → her 5 dakikada bir (Amazon karşılığı)
//   dispatch-poll-orders  → her 30 dakikada bir
//   refresh-tokens        → her 30 dakikada bir (tüm hesaplar)
//   distribute-products   → her gün 02:00 UTC (cron)
//
// Her çalıştırmada: önce mevcut repeatable job'lar temizlenir (duplicate önleme),
// sonra yeniden eklenir. Bu sayede deployment'ta ayarlar güncellenir.

import {
  connection,
  dispatchPollsQueue,
  dispatchPollOrdersQueue,
  refreshTokensQueue,
  distributeProductsQueue,
  amazonAutoUploadQueue,
  amazonPollOrdersQueue,
  amazonTrackingSyncQueue,
  dispatchAmazonPollsQueue,
  freezeStoresQueue,
  freezeAmazonAccountsQueue,
  ebayAutoUploadQueue,
  retierProductsQueue,
  shopifyPollOrdersQueue,
  shopifyStockIssuesQueue,
  shopifyAutoFulfillQueue,
  shopifyAutoUploadQueue,
  cjSuppliersQueue,
  metaPollCampaignsQueue,
  ebayMessagesQueue,
  opsWatchQueue,
  kaptanWatchQueue,
  partnerWatchQueue,
  ebayCasesQueue,
  ebayAdsQueue,
  listingHealthQueue,
  importAsinSearchQueue,
  etsyProductionQueue,
} from "@/lib/queues";
import { Queue } from "bullmq";

export async function setupScheduler(): Promise<void> {
  await clearRepeatableJobs(etsyProductionQueue, "etsy-production");
  await etsyProductionQueue.add("dispatch", {}, { repeat: { every: 60_000 } });
  // ── ebay-messages: her 15 dakika (alıcı soruları → otomatik cevap / Telegram) ──
  await clearRepeatableJobs(ebayMessagesQueue, "ebay-messages");
  await ebayMessagesQueue.add("ebay-messages", {}, { repeat: { every: 15 * 60 * 1000 } });
  console.log("[scheduler] ebay-messages kuruldu: her 15 dakika");

  // ── ops-watch: her 10 dk nöbet (bot/eklenti/bilgi) + her akşam 21:00 TR özet ──
  await clearRepeatableJobs(opsWatchQueue, "ops-watch");
  await opsWatchQueue.add("watch", {}, { repeat: { every: 10 * 60 * 1000 } });
  await opsWatchQueue.add("summary", {}, { repeat: { pattern: "0 18 * * *" } }); // 18:00 UTC = 21:00 TR
  // eBay satış limiti + önerilen günlük yükleme planı: her gün 03:00 TR (00:00 UTC)
  await opsWatchQueue.add("limits", {}, { repeat: { pattern: "0 0 * * *" } });
  // Politikası/konumu eksik kalan aktif mağazaların kurulumunu 30 dk'da bir tamamla (ilk ilanı bekleme)
  await opsWatchQueue.add("setup-retry", {}, { repeat: { every: 30 * 60 * 1000 } });
  console.log("[scheduler] ops-watch kuruldu: 10 dk nöbet + 21:00 özet + 03:00 limit yenileme + 30 dk kurulum tekrarı");
  // İlan olayları (Stok & Fiyat günlüğü): 90 günden eskiyi her gün 04:00 TR (01:00 UTC) parça parça sil
  await opsWatchQueue.add("events-cleanup", {}, { repeat: { pattern: "0 1 * * *" } });
  // Bağlantısı kopuk mağazanın sahibine hatırlatma: her gün 10:00 TR (07:00 UTC)
  await opsWatchQueue.add("reauth-reminder", {}, { repeat: { pattern: "0 7 * * *" } });
  // Ürünü takibe alan alıcıya otomatik teklif: 2 saatte bir
  await opsWatchQueue.add("auto-offers", {}, { repeat: { pattern: "20 */2 * * *" } });

  // ── kaptan-watch: her 10 dk Kaptan görev nöbeti + satış bakımı + 09:00/19:00 Telegram ──
  await clearRepeatableJobs(kaptanWatchQueue, "kaptan-watch");
  await kaptanWatchQueue.add("kaptan-watch", {}, { repeat: { every: 10 * 60 * 1000 } });
  console.log("[scheduler] kaptan-watch kuruldu: her 10 dakika");

  // ── partner-watch: her 5 dk partner hatırlatmaları + 20:00-21:59 TR akşam koç raporu ──
  await clearRepeatableJobs(partnerWatchQueue, "partner-watch");
  await partnerWatchQueue.add("partner-watch", {}, { repeat: { every: 5 * 60 * 1000 } });
  console.log("[scheduler] partner-watch kuruldu: her 5 dakika");

  // ── ebay-cases: her 30 dk (inquiry / iade / eBay vakası → EbayCase + Telegram) ──
  await clearRepeatableJobs(ebayCasesQueue, "ebay-cases");
  await ebayCasesQueue.add("ebay-cases", {}, { repeat: { every: 30 * 60 * 1000 } });
  console.log("[scheduler] ebay-cases kuruldu: her 30 dakika");

  // ── ebay-ads: günde 1 kez 02:30 TR (23:30 UTC) — Promoted Listings Standard reklam ekleme ──
  await clearRepeatableJobs(ebayAdsQueue, "ebay-ads");
  await ebayAdsQueue.add("ebay-ads", {}, { repeat: { pattern: "30 23 * * *" } });
  console.log("[scheduler] ebay-ads kuruldu: her gün 23:30 UTC");

  // ── listing-health: her gün 05:00 UTC — Hesap Kalkanı + ilan trafiği + İlan Doktoru + Rotasyon ──
  await clearRepeatableJobs(listingHealthQueue, "listing-health");
  await listingHealthQueue.add("listing-health", {}, { repeat: { pattern: "0 5 * * *" } });
  console.log("[scheduler] listing-health kuruldu: her gün 05:00 UTC");

  // ── import-asin-search: her 10 dk (başlık aramasında biten sonuçları ilanlara uygula) ──
  await clearRepeatableJobs(importAsinSearchQueue, "import-asin-search");
  await importAsinSearchQueue.add("import-asin-search", {}, { repeat: { every: 10 * 60 * 1000 } });
  console.log("[scheduler] import-asin-search kuruldu: her 10 dakika");

  // ── dispatch-polls: her 5 dakika ────────────────────────────────────────────
  await clearRepeatableJobs(dispatchPollsQueue, "dispatch-polls");
  await dispatchPollsQueue.add(
    "dispatch-polls",
    {},
    {
      repeat: { every: 5 * 60 * 1000 }, // 5 dakika (ms)
    }
  );
  console.log("[scheduler] dispatch-polls kuruldu: her 5 dakika");

  // ── dispatch-poll-orders: her 30 dakika ─────────────────────────────────────
  await clearRepeatableJobs(dispatchPollOrdersQueue, "dispatch-poll-orders");
  await dispatchPollOrdersQueue.add(
    "dispatch-poll-orders",
    {},
    {
      repeat: { every: 30 * 60 * 1000 }, // 30 dakika (ms)
    }
  );
  console.log("[scheduler] dispatch-poll-orders kuruldu: her 30 dakika");

  // ── refresh-tokens: her 30 dakika (tüm hesaplar) ─────────────────────────────
  await clearRepeatableJobs(refreshTokensQueue, "refresh-tokens");
  await refreshTokensQueue.add(
    "refresh-tokens",
    {}, // ebayAccountId undefined → tüm süresi yaklaşan hesaplar
    {
      repeat: { every: 30 * 60 * 1000 }, // 30 dakika (ms)
    }
  );
  console.log("[scheduler] refresh-tokens kuruldu: her 30 dakika");

  // ── distribute-products: her gün 02:00 UTC ───────────────────────────────────
  await clearRepeatableJobs(distributeProductsQueue, "distribute-products");
  await distributeProductsQueue.add(
    "distribute-products",
    {}, // userId undefined → tüm kullanıcılara dağıt
    {
      repeat: { pattern: "0 2 * * *" }, // cron: 02:00 UTC her gün
    }
  );
  console.log("[scheduler] distribute-products kuruldu: her gün 02:00 UTC");

  // NOT: amazon-radar-scan zamanlaması KALDIRILDI — AmazonBot radarı artık Radar
  // projesinde (urun-radari) kendi takviminde çalışıp /api/amazon-depot/intake'e yollar.

  // ── dispatch-amazon-polls: her 5 dakika (eBay'deki dispatch-polls'ün karşılığı) ──
  // Yüklenmiş Amazon ürünlerinin fiyat/stok takibinin kalbi — bu olmadan bir ürün
  // Amazon'a yüklendikten sonra asla güncellenmez (eski fiyat/stokla sonsuza kalır).
  await clearRepeatableJobs(dispatchAmazonPollsQueue, "dispatch-amazon-polls");
  await dispatchAmazonPollsQueue.add(
    "dispatch-amazon-polls",
    {},
    { repeat: { every: 5 * 60 * 1000 } } // 5 dakika (ms)
  );
  console.log("[scheduler] dispatch-amazon-polls kuruldu: her 5 dakika");

  // ── amazon-auto-upload: SAATTE BİR tetiklenir (oto-yükleme açık tüm kullanıcılar) ──
  // Worker her tetiklenmede kullanıcının KENDİ amazonUploadSchedule/Hour tercihine
  // göre "şu an sırası mı?" diye eler (bkz. ebay-auto-upload'daki aynı desen).
  await clearRepeatableJobs(amazonAutoUploadQueue, "amazon-auto-upload");
  await amazonAutoUploadQueue.add(
    "amazon-auto-upload",
    {}, // userId undefined → tüm açık kullanıcılar (her biri kendi zamanlamasına göre elenir)
    { repeat: { pattern: "0 * * * *" } }
  );
  console.log("[scheduler] amazon-auto-upload kuruldu: saatte bir nabız (kullanıcı zamanlamasına göre elenir)");

  // ── amazon-poll-orders: her 30 dakika (SP-API getOrders → Siparişlerim) ──────
  await clearRepeatableJobs(amazonPollOrdersQueue, "amazon-poll-orders");
  await amazonPollOrdersQueue.add(
    "amazon-poll-orders",
    {}, // tüm hesaplar
    { repeat: { every: 30 * 60 * 1000 } }
  );
  console.log("[scheduler] amazon-poll-orders kuruldu: her 30 dakika");

  // ── shopify-poll-orders: her 30 dakika (Admin GraphQL orders → Siparişler) ───
  await clearRepeatableJobs(shopifyPollOrdersQueue, "shopify-poll-orders");
  await shopifyPollOrdersQueue.add(
    "shopify-poll-orders",
    {}, // shopifyAccountId undefined → aktif tüm mağazalar
    { repeat: { every: 30 * 60 * 1000 } }
  );
  console.log("[scheduler] shopify-poll-orders kuruldu: her 30 dakika");

  // ── shopify-stock-issues: saatte bir (stoksuz sipariş 48 sa → otomatik iade,
  //    stok dönünce sorunu kapat, 14+ gün stoksuz ürünü arşivle) ─────────────────
  await clearRepeatableJobs(shopifyStockIssuesQueue, "shopify-stock-issues");
  await shopifyStockIssuesQueue.add(
    "shopify-stock-issues",
    {},
    { repeat: { every: 60 * 60 * 1000 } }
  );
  console.log("[scheduler] shopify-stock-issues kuruldu: saatte bir");

  // ── cj-suppliers: 2 saatte bir (CJ sourcing gönder/sorgula + stok/kargo tazele).
  //    CJ_API_KEY yoksa job kendini atlar. ─────────────────────────────────────────
  await clearRepeatableJobs(cjSuppliersQueue, "cj-suppliers");
  await cjSuppliersQueue.add("cj-suppliers", {}, { repeat: { every: 2 * 60 * 60 * 1000 } });
  console.log("[scheduler] cj-suppliers kuruldu: 2 saatte bir");

  // ── shopify-auto-fulfill: 15 dakikada bir (açık mağazalarda ödenmiş siparişi CJ'den
  //    ver, belirsizleri düzelt, takip numarasını Shopify'a yaz). CJ yoksa atlar. ───
  await clearRepeatableJobs(shopifyAutoFulfillQueue, "shopify-auto-fulfill");
  await shopifyAutoFulfillQueue.add("shopify-auto-fulfill", {}, { repeat: { every: 15 * 60 * 1000 } });
  console.log("[scheduler] shopify-auto-fulfill kuruldu: 15 dakikada bir");

  // ── shopify-auto-upload: 3 saatte bir (otomatik ürün akışı açık mağazalara depodan
  //    kurallara uyan yeni ürünleri yükler; günlük adet + paket limiti aşılmaz). ───
  await clearRepeatableJobs(shopifyAutoUploadQueue, "shopify-auto-upload");
  await shopifyAutoUploadQueue.add("shopify-auto-upload", {}, { repeat: { every: 3 * 60 * 60 * 1000 } });
  console.log("[scheduler] shopify-auto-upload kuruldu: 3 saatte bir");

  // ── meta-poll-campaigns: her 30 dakika (harcama/gösterim/tıklama senkronu) ───
  await clearRepeatableJobs(metaPollCampaignsQueue, "meta-poll-campaigns");
  await metaPollCampaignsQueue.add(
    "meta-poll-campaigns",
    {},
    { repeat: { every: 30 * 60 * 1000 } }
  );
  console.log("[scheduler] meta-poll-campaigns kuruldu: her 30 dakika");

  // NOT: amazon-depot-watchdog KALDIRILDI — depo doldurma Radar'ın zamanlanmış
  // taramasıyla olur (yerelden radar tetiklemesi yok).

  // ── amazon-tracking-sync: her 2 saat (AliExpress sipariş → kargo no) ─────────
  await clearRepeatableJobs(amazonTrackingSyncQueue, "amazon-tracking-sync");
  await amazonTrackingSyncQueue.add(
    "amazon-tracking-sync",
    {},
    { repeat: { every: 2 * 60 * 60 * 1000 } }
  );
  console.log("[scheduler] amazon-tracking-sync kuruldu: her 2 saat");

  // ── freeze-stores: her saat (deneme/paket süresi biten mağazaları dondur) ────
  await clearRepeatableJobs(freezeStoresQueue, "freeze-stores");
  await freezeStoresQueue.add(
    "freeze-stores",
    {},
    { repeat: { every: 60 * 60 * 1000 } } // 1 saat (ms)
  );
  console.log("[scheduler] freeze-stores kuruldu: her saat");

  // ── freeze-amazon-accounts: her saat (deneme/paket süresi biten Amazon hesapları) ──
  await clearRepeatableJobs(freezeAmazonAccountsQueue, "freeze-amazon-accounts");
  await freezeAmazonAccountsQueue.add(
    "freeze-amazon-accounts",
    {},
    { repeat: { every: 60 * 60 * 1000 } } // 1 saat (ms)
  );
  console.log("[scheduler] freeze-amazon-accounts kuruldu: her saat");

  // ── retier-products: her gün 01:30 UTC (satış-hızına göre tarama grubu) ──────
  await clearRepeatableJobs(retierProductsQueue, "retier-products");
  await retierProductsQueue.add(
    "retier-products",
    {},
    { repeat: { pattern: "30 1 * * *" } }
  );
  console.log("[scheduler] retier-products kuruldu: her gün 01:30 UTC");

  // Kaldırılan scraper kota işi: Redis'te kalan tekrarlı kayıt + bekleyen işler tamamen silinir
  await dropObsoleteQueue("scraper-usage-check");

  // ── ebay-auto-upload: SAATTE BİR tetiklenir (oto-yükleme açık tüm kullanıcılar) ──
  // Worker her tetiklenmede kullanıcının KENDİ uploadSchedule/uploadScheduleHour
  // tercihine göre "şu an sırası mı?" diye eler (lib/auto-upload-schedule.ts) —
  // saatlik tetikleme sadece bu kontrolü mümkün kılan bir "nabız", her kullanıcı
  // gerçekten sadece kendi seçtiği sıklıkta çalışır.
  await clearRepeatableJobs(ebayAutoUploadQueue, "ebay-auto-upload");
  await ebayAutoUploadQueue.add(
    "ebay-auto-upload",
    {}, // userId yok → tüm açık kullanıcılar (her biri kendi zamanlamasına göre elenir)
    { repeat: { pattern: "0 * * * *" } }
  );
  console.log("[scheduler] ebay-auto-upload kuruldu: saatte bir nabız (kullanıcı zamanlamasına göre elenir)");
}

/**
 * Belirtilen queue'daki tüm repeatable job'ları temizler.
 * Deployment'ta ayar güncellemelerinin geçerli olması için gerekli.
 */
/** Artık kodu olmayan eski kuyruğu Redis'ten siler (tekrarlı iş kaydı ve bekleyenler dahil). */
async function dropObsoleteQueue(name: string): Promise<void> {
  const queue = new Queue(name, { connection });
  try {
    await queue.obliterate({ force: true });
    console.log(`[scheduler] ${name}: kaldırılan kuyruk Redis'ten temizlendi`);
  } catch (err) {
    console.error(`[scheduler] ${name} kuyruk temizleme hatası:`, err instanceof Error ? err.message : String(err));
  } finally {
    await queue.close().catch(() => undefined);
  }
}

async function clearRepeatableJobs(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  queue: { getRepeatableJobs: () => Promise<Array<{ key: string; name: string }>>; removeRepeatableByKey: (key: string) => Promise<boolean> },
  queueName: string
): Promise<void> {
  try {
    const repeatableJobs = await queue.getRepeatableJobs();
    if (repeatableJobs.length === 0) return;

    for (const job of repeatableJobs) {
      await queue.removeRepeatableByKey(job.key);
    }

    console.log(
      `[scheduler] ${queueName}: ${repeatableJobs.length} eski repeatable job temizlendi`
    );
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    console.error(
      `[scheduler] ${queueName} temizleme hatası: ${errMsg}`
    );
    // Temizleme hatası ölümcül değil — kuruluma devam et
  }
}
