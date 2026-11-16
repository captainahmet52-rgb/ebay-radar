// shopify-auto-upload worker — 3 saatte bir: otomatik ürün akışı AÇIK mağazalara,
// depoya düşen (Radar) ürünlerden satıcının kurallarına uyanları yükler.
// Günlük adet (UTC günü) ve paket ürün limiti asla aşılmaz; erişimi bitmiş
// (deneme/paket), bağlantısı kopmuş ya da uygulaması kaldırılmış mağazalar atlanır.
// Yükleme elle yüklemeyle aynı yoldan geçer (src/lib/shopify/listing-create.ts).
//
// MALİYET: her YENİ depo ürünü ilk yüklemede ücretli AI görsel/metin üretir
// (ürün başına bir kez, sonra önbellek). Deneme mağazası günde TRIAL_DAILY_CAP,
// tüm sistem günde AUTO_UPLOAD_GLOBAL_DAILY_CAP otomatik yüklemeyle sınırlı.
import { Worker, Job } from "bullmq";
import type { ConnectionOptions } from "bullmq";
import { prisma } from "@/lib/prisma";
import { storeAccessState } from "@/lib/store-access";
import { createShopifyListingFromDepot } from "@/lib/shopify/listing-create";
import {
  CANDIDATE_ORDER,
  candidateWhere,
  effectiveDailyLimit,
  isWithinCost,
  remainingAutoUploads,
  startOfUtcDay,
} from "@/lib/shopify/auto-upload";
import type { ShopifyAutoUploadJobData } from "@/lib/queues";

// Aday tarama sayfası + tur başına üst sınır (eleme sonrası ihtiyacı dolduramazsa
// sonraki sayfalara bakılır; sonsuz taramaya da düşülmez)
const SCAN_PAGE = 50;
const MAX_SCAN = 500;
const GLOBAL_DAILY_CAP = Math.max(0, Number(process.env.AUTO_UPLOAD_GLOBAL_DAILY_CAP ?? 200) || 200);

type AutoUploadAccount = Awaited<ReturnType<typeof loadAccounts>>[number];

function loadAccounts(shopifyAccountId?: string) {
  return prisma.shopifyAccount.findMany({
    where: {
      ...(shopifyAccountId ? { id: shopifyAccountId } : {}),
      autoUploadEnabled: true,
    },
    select: {
      id: true,
      userId: true,
      shopDomain: true,
      isActive: true,
      uninstalledAt: true,
      accessTokenEncrypted: true,
      trialEndsAt: true,
      paidUntil: true,
      productLimit: true,
      autoUploadDailyLimit: true,
      autoUploadMinOrders: true,
      autoUploadMinRating: true,
      autoUploadMaxCostUsd: true,
    },
  });
}

/** Mağaza otomatik yükleme alabilir mi? Alamıyorsa satıcıya gösterilecek sebep. */
function blockedReason(account: AutoUploadAccount): string | null {
  if (account.uninstalledAt) return "Uygulama mağazadan kaldırılmış — yeniden bağla";
  if (!account.accessTokenEncrypted) return "Mağaza bağlantısı eksik — yeniden bağla";
  if (!account.isActive || storeAccessState(account) === "frozen") return "Deneme/paket süresi bitti — akış duraklatıldı";
  return null;
}

function countActiveListings(accountId: string): Promise<number> {
  return prisma.shopifyListing.count({ where: { shopifyAccountId: accountId, status: { not: "ended" } } });
}

function countAutoToday(where: { shopifyAccountId?: string } = {}): Promise<number> {
  return prisma.shopifyListing.count({ where: { ...where, source: "auto", createdAt: { gte: startOfUtcDay() } } });
}

async function uploadForAccount(
  account: AutoUploadAccount,
  globalLeft: number,
  log: (m: string) => void
): Promise<{ result: string; uploaded: number }> {
  const dailyLimit = effectiveDailyLimit(account.autoUploadDailyLimit, storeAccessState(account));
  const [uploadedToday, activeListings] = await Promise.all([
    countAutoToday({ shopifyAccountId: account.id }),
    countActiveListings(account.id),
  ]);
  const remaining = Math.min(
    globalLeft,
    remainingAutoUploads({ dailyLimit, uploadedToday, productLimit: account.productLimit, activeListings })
  );
  if (remaining === 0) {
    if (activeListings >= account.productLimit) {
      return { result: `Paket ürün limiti dolu (${activeListings}/${account.productLimit})`, uploaded: 0 };
    }
    if (globalLeft === 0) return { result: "Sistemin bugünkü otomatik yükleme kapasitesi doldu", uploaded: 0 };
    return { result: `Bugünün otomatik yükleme hakkı doldu (${uploadedToday}/${dailyLimit})`, uploaded: 0 };
  }

  // Yüklenen ürün sorgu kümesinden çıkar (shopifyListings none) → sayfa ofseti
  // yalnız ELENİP kümede kalan ürün kadar ilerler, yoksa aday atlanırdı
  let uploaded = 0;
  let offset = 0;
  let scanned = 0;
  while (uploaded < remaining && scanned < MAX_SCAN) {
    const page = await prisma.amazonDepotProduct.findMany({
      where: candidateWhere(account.id, account),
      orderBy: CANDIDATE_ORDER,
      skip: offset,
      take: SCAN_PAGE,
      select: { id: true, title: true, aliCostUsd: true, aliShippingUsd: true, aliStockStatus: true, aliStockQty: true },
    });
    for (const product of page) {
      if (uploaded >= remaining) break;
      scanned++;
      if (!isWithinCost(product, account.autoUploadMaxCostUsd)) {
        offset++;
        continue;
      }
      // Paket limiti her yüklemeden hemen önce yeniden sayılır: aynı anda yapılan
      // elle yüklemeler limiti aşırmasın
      if ((await countActiveListings(account.id)) >= account.productLimit) {
        return { result: `${uploaded} ürün yüklendi — paket ürün limiti doldu`, uploaded };
      }
      const created = await createShopifyListingFromDepot({
        userId: account.userId,
        accountId: account.id,
        product,
        source: "auto",
      });
      if (created.ok) {
        uploaded++;
        log(`${account.shopDomain}: yüklendi "${(product.title ?? product.id).slice(0, 60)}" $${created.salePrice}`);
      } else if (created.reason !== "duplicate") {
        offset++; // stoksuz → kümede kalır
      }
    }
    if (page.length < SCAN_PAGE) break;
  }

  if (uploaded === 0) return { result: "Kurallara uyan yeni ürün yok — kuralları gevşetebilirsin", uploaded };
  return { result: `${uploaded} ürün yüklendi (bugün toplam ${uploadedToday + uploaded}/${dailyLimit})`, uploaded };
}

async function processShopifyAutoUpload(job: Job<ShopifyAutoUploadJobData>): Promise<void> {
  const log = (m: string) => void job.log(m);
  const accounts = await loadAccounts(job.data.shopifyAccountId);
  let globalLeft = Math.max(0, GLOBAL_DAILY_CAP - (await countAutoToday()));
  log(`Otomatik ürün akışı: ${accounts.length} mağaza, sistemde bugün kalan kapasite ${globalLeft}`);

  for (const account of accounts) {
    let result: string;
    const blocked = blockedReason(account);
    if (blocked) {
      result = blocked;
    } else {
      try {
        const out = await uploadForAccount(account, globalLeft, log);
        result = out.result;
        globalLeft = Math.max(0, globalLeft - out.uploaded);
      } catch (err) {
        // Bir mağazanın hatası diğerlerini durdurmaz
        result = `Hata: ${err instanceof Error ? err.message : String(err)}`.slice(0, 300);
        console.error(`[shopify-auto-upload] ${account.shopDomain}: ${result}`);
      }
    }
    log(`${account.shopDomain}: ${result}`);
    await prisma.shopifyAccount
      .update({ where: { id: account.id }, data: { autoUploadLastRunAt: new Date(), autoUploadLastResult: result } })
      .catch(() => {});
  }
}

export function createShopifyAutoUploadWorker(connection: ConnectionOptions): Worker {
  const worker = new Worker<ShopifyAutoUploadJobData>("shopify-auto-upload", processShopifyAutoUpload, {
    connection,
    concurrency: 1, // aynı mağaza iki turda paralel işlenip günlük limiti aşmasın
    lockDuration: 10 * 60 * 1000,
  });

  worker.on("completed", (job) => console.log(`[shopify-auto-upload] ✓ ${job.id}`));
  worker.on("failed", (job, err) => console.error(`[shopify-auto-upload] ✗ ${job?.id} | ${err.message}`));
  worker.on("error", (err) => console.error("[shopify-auto-upload] worker hatası:", err));

  return worker;
}
