// BullMQ Queue tanımları — hem API route'ları hem worker bu modülü kullanır.
// BullMQ'nun kendi dahili ioredis'ini kullanıyoruz — dış ioredis import YOK.
// connection: URL string veya {host,port} config — type çakışmasını önler.

import { Queue } from "bullmq";
import type { ConnectionOptions, QueueOptions } from "bullmq";

const redisUrl = process.env.REDIS_URL ?? "redis://localhost:6379";

function parseRedisUrl(url: string): ConnectionOptions {
  try {
    const parsed = new URL(url);
    return {
      host: parsed.hostname || "localhost",
      port: parseInt(parsed.port || "6379", 10),
      password: parsed.password || undefined,
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
    } as ConnectionOptions;
  } catch {
    return { host: "localhost", port: 6379, maxRetriesPerRequest: null } as ConnectionOptions;
  }
}

export const connection = parseRedisUrl(redisUrl);

// KRİTİK — build sırasında Redis'e bağlanma.
// `next build`in "Collecting page data" aşaması API route modüllerini import eder;
// bu modüldeki her `new Queue()` BullMQ'yu Redis'e ZORLA bağlatır (BullMQ lazyConnect'i
// dinlemez). Build ortamında 'redis' adresi çözülemez → ENOTFOUND retry fırtınası →
// build exit 255 ile çöker. Next build sırasında NEXT_PHASE === "phase-production-build"
// olur; o anda gerçek Queue yerine, erişilirse hata fırlatan bir stub döndürürüz
// (build'de kuyruk metodu zaten çağrılmaz). Runtime'da (next start + worker süreci)
// NEXT_PHASE bu değer DEĞİLDİR → normal Queue oluşturulur ve çalışır.
const IS_BUILD = process.env.NEXT_PHASE === "phase-production-build";

function createQueue<D = unknown, R = unknown, N extends string = string>(
  name: string,
  opts: QueueOptions
): Queue<D, R, N> {
  if (IS_BUILD) {
    return new Proxy({} as Queue<D, R, N>, {
      get(_target, prop) {
        throw new Error(
          `BullMQ kuyruğu '${name}' build aşamasında kullanılamaz (erişilen: ${String(prop)})`
        );
      },
    });
  }
  return new Queue<D, R, N>(name, opts);
}

// ─── Job veri tipleri ──────────────────────────────────────────────────────────
export interface PollProductJobData {
  productId: string;
  // true → duraklatılmış ürünü yeniden değerlendir (auto-recovery)
  recovery?: boolean;
  // Stok eklentisinin okuduğu hazır veri (yoksa iş eklentiyi bekler, hiçbir şey yazmaz)
  prefetched?: import("@/types").ScraperResult;
  source?: "extension";
}

export interface VerifyOrderJobData {
  orderId: string;
  /** Eklenti verisi beklenirken yeniden eklenen işin bekleme sayacı (bkz. verify-order.ts) */
  waits?: number;
  /** Okunamayan sayfa için istenen yeni okuma sayısı */
  refreshes?: number;
}

export interface UpdateListingJobData {
  listingId: string;
  price: number;
  qty: number;
}

export interface PollOrdersJobData {
  ebayAccountId: string;
}

// ─── Kuyruklar ─────────────────────────────────────────────────────────────────
// 3. generic param (NameType) açıkça string — ExtractNameType string literal hatasını önler
export const pollProductQueue = createQueue<PollProductJobData, void, string>("poll-product", {
  connection,
  defaultJobOptions: {
    attempts: 3,
    backoff: {
      type: "exponential",
      delay: 5000, // 5 sn → 10 sn → 20 sn
    },
    // Stable jobId (poll-product:<id>) kullanılıyor; tamamlanan job HEMEN silinmeli ki
    // bir sonraki tarama turunda aynı ürün tekrar kuyruğa eklenebilsin (tıkanma önleme).
    removeOnComplete: true,
    removeOnFail: { count: 500 },
  },
});

export const verifyOrderQueue = createQueue<VerifyOrderJobData, void, string>("verify-order", {
  connection,
  defaultJobOptions: {
    attempts: 2,
    backoff: {
      type: "fixed",
      delay: 3000,
    },
    // Sipariş doğrulama kritik — fail joblar uzun süre saklanır
    removeOnComplete: { count: 200 },
    removeOnFail: { count: 1000 },
  },
});

export const updateListingQueue = createQueue<UpdateListingJobData, void, string>(
  "update-listing",
  {
    connection,
    defaultJobOptions: {
      attempts: 4,
      backoff: {
        type: "exponential",
        delay: 2000,
      },
      removeOnComplete: { count: 200 },
      removeOnFail: { count: 500 },
    },
  }
);

export const pollOrdersQueue = createQueue<PollOrdersJobData, void, string>("poll-orders", {
  connection,
  defaultJobOptions: {
    attempts: 3,
    backoff: {
      type: "exponential",
      delay: 5000,
    },
    // Stable jobId (poll-orders:<accountId>) kullanılıyor. Tamamlanan job geçmişte
    // tutulursa (count: 100) aynı jobId tekrar EKLENEMEZ → sonraki dispatch turunda
    // o hesabın siparişleri ÇEKİLMEZ = sipariş çekme tıkanır. pollProductQueue gibi
    // tamamlananı HEMEN sil ki her tur tekrar enqueue edilebilsin. Düşen iş de aynı sebeple
    // silinir: kuyrukta kalırsa o mağazanın siparişleri bir daha hiç çekilmez.
    removeOnComplete: true,
    removeOnFail: true,
  },
});

// ─── Dağıtım Kuyruğu ───────────────────────────────────────────────────────────
export interface DistributeProductsJobData {
  userId?: string; // undefined ise tüm kullanıcılara dağıt
}

export const distributeProductsQueue = createQueue<DistributeProductsJobData, void, string>(
  "distribute-products",
  {
    connection,
    defaultJobOptions: {
      attempts: 2,
      backoff: { type: "fixed", delay: 5000 },
      removeOnComplete: { count: 100 },
      removeOnFail: { count: 200 },
    },
  }
);

// NOT: AmazonBot RADAR kuyruğu (amazon-radar-scan) KALDIRILDI — keşif/skorlama
// Radar projesine (urun-radari) taşındı; kazananlar /api/amazon-depot/intake ile gelir.

// ─── AmazonBot Oto-Yükleme Kuyruğu ─────────────────────────────────────────────
export interface AmazonAutoUploadJobData {
  userId?: string; // undefined → oto-yükleme açık tüm kullanıcılar
}

export const amazonAutoUploadQueue = createQueue<AmazonAutoUploadJobData, void, string>(
  "amazon-auto-upload",
  {
    connection,
    defaultJobOptions: {
      attempts: 2,
      backoff: { type: "fixed", delay: 5000 },
      removeOnComplete: { count: 100 },
      removeOnFail: { count: 200 },
    },
  }
);

// ─── AmazonBot Stok/Fiyat Tarama Kuyruğu ───────────────────────────────────────
export interface AmazonPollProductJobData {
  depotProductId: string;
}

export const amazonPollProductQueue = createQueue<AmazonPollProductJobData, void, string>(
  "amazon-poll-product",
  {
    connection,
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: "exponential", delay: 5000 },
      // Stable jobId (amazon-poll-product:<id>) kullanılıyor; tamamlanan job HEMEN
      // silinmeli ki bir sonraki tarama turunda aynı ürün tekrar kuyruğa eklenebilsin
      // (poll-product'taki (eBay) aynı desen — bkz. o kuyruğun yorumu).
      removeOnComplete: true,
      removeOnFail: { count: 500 },
    },
  }
);

// ─── AmazonBot Listing Güncelleme Kuyruğu (SP-API putListingsItem — fiyat/stok) ──
export interface AmazonUpdateListingJobData {
  listingId: string;
  price: number;
  qty: number;
}

export const amazonUpdateListingQueue = createQueue<AmazonUpdateListingJobData, void, string>(
  "amazon-update-listing",
  {
    connection,
    defaultJobOptions: {
      attempts: 4,
      backoff: { type: "exponential", delay: 2000 },
      removeOnComplete: { count: 200 },
      removeOnFail: { count: 500 },
    },
  }
);

// ─── ShopifyBot Listing Güncelleme Kuyruğu (fiyat/stok/pause senkronu) ─────────
export interface ShopifyUpdateListingJobData {
  listingId: string;
  price: number;
  qty: number;
  // true → ürün Shopify'da DRAFT'a çekilir (stok bitti/spike), false → ACTIVE
  pause?: boolean;
}

export const shopifyUpdateListingQueue = createQueue<ShopifyUpdateListingJobData, void, string>(
  "shopify-update-listing",
  {
    connection,
    defaultJobOptions: {
      attempts: 4,
      backoff: { type: "exponential", delay: 2000 },
      removeOnComplete: { count: 200 },
      removeOnFail: { count: 500 },
    },
  }
);

// ─── ShopifyBot Sipariş Çekme Kuyruğu (Admin GraphQL orders) ───────────────────
export interface ShopifyPollOrdersJobData {
  shopifyAccountId?: string; // undefined → aktif tüm Shopify hesapları
}

export const shopifyPollOrdersQueue = createQueue<ShopifyPollOrdersJobData, void, string>(
  "shopify-poll-orders",
  {
    connection,
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: "exponential", delay: 5000 },
      removeOnComplete: { count: 100 },
      removeOnFail: { count: 300 },
    },
  }
);

// ─── Shopify Stok Sorunları (stoksuz sipariş iadesi + uzun stoksuz arşiv) ──────
export interface ShopifyStockIssuesJobData {
  _trigger?: string;
}

export const shopifyStockIssuesQueue = createQueue<ShopifyStockIssuesJobData, void, string>(
  "shopify-stock-issues",
  {
    connection,
    defaultJobOptions: {
      attempts: 2,
      backoff: { type: "fixed", delay: 30_000 },
      removeOnComplete: { count: 50 },
      removeOnFail: { count: 100 },
    },
  }
);

// ─── CJ Tedarikçi Senkronu (sourcing gönder/sorgula + stok/kargo tazele) ──────
export interface CjSuppliersJobData {
  _trigger?: string;
}

export const cjSuppliersQueue = createQueue<CjSuppliersJobData, void, string>("cj-suppliers", {
  connection,
  defaultJobOptions: {
    attempts: 1, // tur kendi içinde ürün bazında hata toleranslı; bir sonraki tur telafi eder
    removeOnComplete: { count: 50 },
    removeOnFail: { count: 100 },
  },
});

// ─── Shopify Otomatik Sipariş (CJ'den ver + takip numarasını Shopify'a yaz) ───
export interface ShopifyAutoFulfillJobData {
  _trigger?: string;
}

export const shopifyAutoFulfillQueue = createQueue<ShopifyAutoFulfillJobData, void, string>(
  "shopify-auto-fulfill",
  {
    connection,
    defaultJobOptions: {
      // Para hareketi var: job TEKRARLANMAZ — belirsizlikleri bir sonraki tur reconcile eder
      attempts: 1,
      removeOnComplete: { count: 50 },
      removeOnFail: { count: 100 },
    },
  }
);

// ─── Shopify Otomatik Ürün Akışı (depodan kurallara uyan ürünleri yükle) ───────
export interface ShopifyAutoUploadJobData {
  shopifyAccountId?: string; // undefined → akışı açık tüm mağazalar
}

export const shopifyAutoUploadQueue = createQueue<ShopifyAutoUploadJobData, void, string>(
  "shopify-auto-upload",
  {
    connection,
    defaultJobOptions: {
      // Tekrar denenmez: bir sonraki tur zaten 3 saat sonra; yarım tur limiti aşmaz
      attempts: 1,
      removeOnComplete: { count: 50 },
      removeOnFail: { count: 100 },
    },
  }
);

// ─── Meta Kampanya Senkronu (harcama/gösterim/tıklama metrikleri) ─────────────
export interface MetaPollCampaignsJobData {
  _trigger?: string;
}

export const metaPollCampaignsQueue = createQueue<MetaPollCampaignsJobData, void, string>(
  "meta-poll-campaigns",
  {
    connection,
    defaultJobOptions: {
      attempts: 2,
      backoff: { type: "fixed", delay: 5000 },
      removeOnComplete: { count: 50 },
      removeOnFail: { count: 100 },
    },
  }
);

// ─── AmazonBot Sipariş-Anı Doğrulama (canlı stok/fiyat kontrolü) ──────────────
export interface AmazonVerifyOrderJobData {
  orderId: string;
}

export const amazonVerifyOrderQueue = createQueue<AmazonVerifyOrderJobData, void, string>(
  "amazon-verify-order",
  {
    connection,
    defaultJobOptions: {
      attempts: 2,
      backoff: { type: "fixed", delay: 3000 },
      removeOnComplete: { count: 200 },
      removeOnFail: { count: 500 },
    },
  }
);

// ─── AmazonBot Oto-Sipariş (AliExpress'e oto-buy) ──────────────────────────────
export interface AmazonFulfillOrderJobData {
  orderId: string;
}

export const amazonFulfillOrderQueue = createQueue<AmazonFulfillOrderJobData, void, string>(
  "amazon-fulfill-order",
  {
    connection,
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: "exponential", delay: 8000 },
      removeOnComplete: { count: 200 },
      removeOnFail: { count: 500 },
    },
  }
);

// ─── AmazonBot Takip Senkronu (AliExpress sipariş → kargo no çek) ──────────────
export interface AmazonTrackingSyncJobData {
  _trigger?: string;
}

export const amazonTrackingSyncQueue = createQueue<AmazonTrackingSyncJobData, void, string>(
  "amazon-tracking-sync",
  {
    connection,
    defaultJobOptions: {
      attempts: 2,
      removeOnComplete: { count: 50 },
      removeOnFail: { count: 100 },
    },
  }
);

// NOT: AmazonBot Depo Bekçisi (amazon-depot-watchdog) KALDIRILDI — depo doldurma
// artık Radar projesinin zamanlanmış taramasıyla olur (yerelden radar tetiklenmez).

// ─── AmazonBot Sipariş Çekme Kuyruğu (SP-API getOrders) ────────────────────────
export interface AmazonPollOrdersJobData {
  amazonAccountId?: string; // undefined → tüm Amazon hesapları
}

export const amazonPollOrdersQueue = createQueue<AmazonPollOrdersJobData, void, string>(
  "amazon-poll-orders",
  {
    connection,
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: "exponential", delay: 5000 },
      removeOnComplete: { count: 100 },
      removeOnFail: { count: 300 },
    },
  }
);

// ─── Token Yenileme Kuyruğu ────────────────────────────────────────────────────
export interface RefreshTokensJobData {
  ebayAccountId?: string; // undefined ise süresi yaklaşan tüm hesapları yenile
}

export const refreshTokensQueue = createQueue<RefreshTokensJobData, void, string>(
  "refresh-tokens",
  {
    connection,
    defaultJobOptions: {
      attempts: 2,
      backoff: { type: "fixed", delay: 5000 },
      removeOnComplete: { count: 100 },
      removeOnFail: { count: 200 },
    },
  }
);

// ─── Dispatch Kuyrukları (Scheduler tarafından tetiklenir) ────────────────────

export interface DispatchPollsJobData {
  _trigger?: string; // boş data, sadece tetikleyici
}

export const dispatchPollsQueue = createQueue<DispatchPollsJobData, void, string>(
  "dispatch-polls",
  {
    connection,
    defaultJobOptions: {
      attempts: 1,
      removeOnComplete: { count: 10 },
      removeOnFail: { count: 20 },
    },
  }
);

export interface DispatchPollOrdersJobData {
  _trigger?: string;
}

export const dispatchPollOrdersQueue = createQueue<DispatchPollOrdersJobData, void, string>(
  "dispatch-poll-orders",
  {
    connection,
    defaultJobOptions: {
      attempts: 1,
      removeOnComplete: { count: 10 },
      removeOnFail: { count: 20 },
    },
  }
);

// ── dispatch-amazon-polls: eBay'deki dispatch-polls'ün Amazon karşılığı ────────
export interface DispatchAmazonPollsJobData {
  _trigger?: string;
}

export const dispatchAmazonPollsQueue = createQueue<DispatchAmazonPollsJobData, void, string>(
  "dispatch-amazon-polls",
  {
    connection,
    defaultJobOptions: {
      attempts: 1,
      removeOnComplete: { count: 10 },
      removeOnFail: { count: 20 },
    },
  }
);

// ── ebay-auto-upload: oto-yükleme açık kullanıcılara depodan ürün listeler ──
export interface EbayAutoUploadJobData {
  userId?: string; // verilmezse tüm açık kullanıcılar
}

export const ebayAutoUploadQueue = createQueue<EbayAutoUploadJobData, void, string>(
  "ebay-auto-upload",
  {
    connection,
    defaultJobOptions: {
      attempts: 1,
      removeOnComplete: { count: 20 },
      removeOnFail: { count: 50 },
    },
  }
);

// ── publish-listing: yeni listing'i eBay'e API ile yayınlar (inventory→offer→publish) ──
export interface PublishListingJobData {
  listingId: string;
  ebayAccountId: string;
  /** AI içerik beklemeleri (tür → kaç kez beklendi); bkz. listing-content planHold */
  holds?: Partial<Record<"missing_keys" | "images_failed" | "copy_failed" | "details_pending", number>>;
}

export const publishListingQueue = createQueue<PublishListingJobData, void, string>(
  "publish-listing",
  {
    connection,
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: "exponential", delay: 5000 },
      removeOnComplete: { count: 100 },
      removeOnFail: { count: 200 },
    },
  }
);

// ── retier-products: satış-hızına göre tarama grubu (hot/normal/dead) ayarlar ──
export interface RetierProductsJobData {
  _trigger?: string;
}

export const retierProductsQueue = createQueue<RetierProductsJobData, void, string>(
  "retier-products",
  {
    connection,
    defaultJobOptions: {
      attempts: 1,
      removeOnComplete: { count: 10 },
      removeOnFail: { count: 20 },
    },
  }
);

// ── freeze-stores: süresi biten (deneme/paket) mağazaları otomatik dondurur ──
export interface FreezeStoresJobData {
  _trigger?: string;
}

export const freezeStoresQueue = createQueue<FreezeStoresJobData, void, string>(
  "freeze-stores",
  {
    connection,
    defaultJobOptions: {
      attempts: 1,
      removeOnComplete: { count: 10 },
      removeOnFail: { count: 20 },
    },
  }
);

// ── freeze-amazon-accounts: süresi biten (deneme/paket) Amazon hesaplarını dondurur ──
export interface FreezeAmazonAccountsJobData {
  _trigger?: string;
}

export const freezeAmazonAccountsQueue = createQueue<FreezeAmazonAccountsJobData, void, string>(
  "freeze-amazon-accounts",
  {
    connection,
    defaultJobOptions: {
      attempts: 1,
      removeOnComplete: { count: 10 },
      removeOnFail: { count: 20 },
    },
  }
);

// ── listing-import: satıcının MEVCUT eBay ilanlarını çek (Trading API keşif fazı) ──
export interface ListingImportJobData {
  importId: string;
}

export const listingImportQueue = createQueue<ListingImportJobData, void, string>(
  "listing-import",
  {
    connection,
    defaultJobOptions: {
      // Keşif uzun sürebilir (10k-100k ilan, sayfalı). Sayfa imleci ile resume edilir,
      // o yüzden az deneme + uzun backoff.
      attempts: 2,
      backoff: { type: "fixed", delay: 15000 },
      removeOnComplete: { count: 50 },
      removeOnFail: { count: 100 },
    },
  }
);

// ── verify-import-match: tek ImportedListing'i Amazon'dan doğrula (SIFIR HATA) ──
export interface VerifyImportMatchJobData {
  importedListingId: string;
  /** Eklenti verisi beklenirken yeniden eklenen işin bekleme sayacı */
  waits?: number;
}

export const verifyImportMatchQueue = createQueue<VerifyImportMatchJobData, void, string>(
  "verify-import-match",
  {
    connection,
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: "exponential", delay: 5000 },
      removeOnComplete: { count: 200 },
      removeOnFail: { count: 500 },
    },
  }
);

// ── ebay-messages: alıcı sorularına otomatik cevap + Telegram (her 15 dk) ─────
export interface EbayMessagesJobData {
  _trigger?: string;
}

export const ebayMessagesQueue = createQueue<EbayMessagesJobData, void, string>("ebay-messages", {
  connection,
  defaultJobOptions: {
    attempts: 1,
    removeOnComplete: { count: 20 },
    removeOnFail: { count: 50 },
  },
});

// ── ops-watch: operasyon nöbetçisi (10 dk) + akşam özeti (Telegram) ────────────
export interface OpsWatchJobData {
  _trigger?: string;
}

export const opsWatchQueue = createQueue<OpsWatchJobData, void, string>("ops-watch", {
  connection,
  defaultJobOptions: {
    attempts: 1,
    removeOnComplete: { count: 20 },
    removeOnFail: { count: 50 },
  },
});

// ── kaptan-watch: Kaptan Paneli görev nöbeti (10 dk) + satış bakımı + Telegram takvimi ──
export interface KaptanWatchJobData {
  _trigger?: string;
}

export const kaptanWatchQueue = createQueue<KaptanWatchJobData, void, string>("kaptan-watch", {
  connection,
  defaultJobOptions: {
    attempts: 1,
    removeOnComplete: { count: 20 },
    removeOnFail: { count: 50 },
  },
});

// ── partner-watch: Partner Paneli hatırlatmaları (5 dk) + akşam koç raporu (20:00-21:59 TR) ──
export interface PartnerWatchJobData {
  _trigger?: string;
}

export const partnerWatchQueue = createQueue<PartnerWatchJobData, void, string>("partner-watch", {
  connection,
  defaultJobOptions: {
    attempts: 1, // 5 dk'da bir zaten tekrar çalışır
    removeOnComplete: { count: 20 },
    removeOnFail: { count: 50 },
  },
});

// ── import-asin-search: SKU'da ASIN olmayan ilanların Amazon başlık araması sonucu ─
// (10 dk) biten aramaları ilanlara dağıtır; eski "unmatched" ilanları kademeli aramaya alır.
export interface ImportAsinSearchJobData {
  _trigger?: string;
}

export const importAsinSearchQueue = createQueue<ImportAsinSearchJobData, void, string>("import-asin-search", {
  connection,
  defaultJobOptions: {
    attempts: 1, // 10 dk'da bir zaten tekrar çalışır
    removeOnComplete: { count: 20 },
    removeOnFail: { count: 50 },
  },
});

// ── etsy-photo-product: kullanıcının kendi ürünü tek fotoğraftan Etsy ilanına ─
export interface EtsyPhotoProductJobData {
  id: string;
}

export const etsyPhotoProductQueue = createQueue<EtsyPhotoProductJobData, void, string>("etsy-photo-product", {
  connection,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: "exponential", delay: 30_000 },
    removeOnComplete: { count: 200 },
    removeOnFail: { count: 200 },
  },
});

/** Ürün başına tek zincir: her adım bir sonrakini gecikmeli ekler. */
export async function enqueuePhotoProduct(id: string, delay = 0): Promise<void> {
  await etsyPhotoProductQueue.add("etsy-photo-product", { id }, { delay, jobId: `etsy-photo-${id}-${Date.now()}` });
}

export interface EtsyProductionJobData { storeId?: string }

export const etsyProductionQueue = createQueue<EtsyProductionJobData, void, string>("etsy-production", {
  connection,
  defaultJobOptions: {
    // Tekrar deneme yok: dispatcher zaten yeniden kuyruğa alır; aynı job id ile
    // retry, yeni fikri eski fikrin görselleriyle birleştirirdi (clientRef runId'ye bağlı).
    attempts: 1,
    removeOnComplete: { count: 100 },
    removeOnFail: { count: 200 },
  },
});

// ── ebay-cases: eBay talepleri (inquiry/iade/vaka) senkronu — her 30 dk ─────────
export interface EbayCasesJobData {
  /** Verilmezse tüm aktif mağazalar. */
  ebayAccountId?: string;
  _trigger?: string;
}

export const ebayCasesQueue = createQueue<EbayCasesJobData, void, string>("ebay-cases", {
  connection,
  defaultJobOptions: {
    attempts: 1, // 30 dk sonra zaten tekrar çalışır
    removeOnComplete: { count: 20 },
    removeOnFail: { count: 50 },
  },
});

// ── ebay-ads: Promoted Listings Standard günlük reklam ekleme ───────────────────
export interface EbayAdsJobData {
  /** Verilmezse reklamı açık tüm mağazalar. */
  ebayAccountId?: string;
  _trigger?: string;
}

export const ebayAdsQueue = createQueue<EbayAdsJobData, void, string>("ebay-ads", {
  connection,
  defaultJobOptions: {
    attempts: 1,
    removeOnComplete: { count: 20 },
    removeOnFail: { count: 50 },
  },
});

// ── ebay-listing-recheck: kullanıcının istediği ilan karşılaştırması ─────────────
export interface EbayListingRecheckJobData {
  ebayAccountId: string;
  eventId: string;
}

export const ebayListingRecheckQueue = createQueue<EbayListingRecheckJobData, void, string>("ebay-listing-recheck", {
  connection,
  defaultJobOptions: { attempts: 1, removeOnComplete: { count: 20 }, removeOnFail: { count: 50 } },
});

// ── listing-health: Hesap Kalkanı + ilan trafiği + İlan Doktoru + Rotasyon (günlük 05:00 UTC) ──
export interface ListingHealthJobData {
  /** Verilmezse tüm aktif mağazalar (günlük tur); verilirse yalnız o mağaza ("Şimdi çalıştır"). */
  ebayAccountId?: string;
  _trigger?: string;
}

export const listingHealthQueue = createQueue<ListingHealthJobData, void, string>("listing-health", {
  connection,
  defaultJobOptions: {
    attempts: 1, // ertesi gün zaten tekrar çalışır; yarım turu tekrar etme
    removeOnComplete: { count: 20 },
    removeOnFail: { count: 50 },
  },
});
