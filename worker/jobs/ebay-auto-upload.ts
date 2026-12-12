// ebay-auto-upload worker — "bilmeyen adam" akışı.
// Oto-yükleme açık kullanıcılara, depodan (DepotProduct) filtrelerine
// uyan ürünleri seçer, Listing oluşturur ve poll-product kuyruğuna atar. poll-product
// güncel Amazon verisini çeker ve publish-listing ile eBay'e API'den YAYINLAR.
// Limitler: mağaza productLimit (paket = mağaza) + günlük tavan (mağaza başına:
// elle dailyUploadLimit → eBay limitine göre recommendedDailyUpload → kullanıcının uploadDailyLimit'i)
// + deneme mağazasında 50. eBay satış limitinin %90'ına gelen mağaza duraklatılır (günde 1 Telegram).
// Avrupa (EBAY_DE) şimdilik kapalı: o mağazalar atlanır.
import { Worker, Job } from "bullmq";
import type { ConnectionOptions } from "bullmq";
import { prisma } from "@/lib/prisma";
import { pollProductQueue, type EbayAutoUploadJobData } from "@/lib/queues";
import { storeAccessState, STORE_TRIAL_PRODUCT_LIMIT } from "@/lib/store-access";
import { shouldRunScheduledUpload, type AutoUploadSchedule } from "@/lib/auto-upload-schedule";
import { isMarketplaceDisabled, MARKETPLACE_DISABLED_MESSAGE } from "@/lib/ebay-markets";
import { accountUploadQuota, effectiveDailyCap, isNearSellingLimit } from "@/lib/ebay/upload-plan";
import { notifyLimitReachedOncePerDay } from "@/lib/ebay/selling-limits";

function startOfToday(): Date {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

/** Bu mağazaya en fazla kaç yeni ürün gidebilir (paket limiti + deneme limiti). */
async function storeRemaining(
  userId: string,
  account: { id: string; productLimit: number } & Parameters<typeof storeAccessState>[0]
): Promise<number> {
  // PAKET = MAĞAZA: ürün limiti bu mağazanın paketine özeldir (mağaza-başına).
  const storeListings = await prisma.listing.count({ where: { userId, ebayAccountId: account.id } });
  let remaining = Math.max(0, account.productLimit - storeListings);
  // Deneme mağazasında mağaza başına 50 ürün
  if (storeAccessState(account) === "trial") {
    remaining = Math.min(remaining, Math.max(0, STORE_TRIAL_PRODUCT_LIMIT - storeListings));
  }
  return remaining;
}

interface AccountQuota {
  accountId: string;
  remaining: number;
  /** true → kullanıcının ortak günlük havuzundan (uploadDailyLimit) düşer. */
  pooled: boolean;
}

type QuotaAccount = { id: string; userId: string; ebayUserId: string; productLimit: number } &
  Parameters<typeof storeAccessState>[0] &
  Parameters<typeof effectiveDailyCap>[0] & { sellingLimitQty: number | null };

/** accountId → adet haritası (tek groupBy; mağaza başına sorgu yok). */
function countMap(rows: { ebayAccountId: string | null; _count: { _all: number } }[]): Map<string, number> {
  return new Map(rows.filter((r) => r.ebayAccountId).map((r) => [r.ebayAccountId as string, r._count._all]));
}

/**
 * Mağaza başına kota: paket/deneme + günlük tavan + eBay limit odası. eBay limitine
 * (%90) gelen mağaza ATLANIR ve satıcıya günde 1 kez haber verilir.
 */
async function buildQuotas(
  user: { id: string; uploadDailyLimit: number },
  accounts: QuotaAccount[]
): Promise<{ quotas: AccountQuota[]; poolToday: number }> {
  const ids = accounts.map((a) => a.id);
  const [todayRows, activeRows] = await Promise.all([
    prisma.listing.groupBy({
      by: ["ebayAccountId"],
      where: { userId: user.id, ebayAccountId: { in: ids }, createdAt: { gte: startOfToday() } },
      _count: { _all: true },
    }),
    prisma.listing.groupBy({
      by: ["ebayAccountId"],
      where: { ebayAccountId: { in: ids }, status: { not: "ended" } },
      _count: { _all: true },
    }),
  ]);
  const todayById = countMap(todayRows);
  const activeById = countMap(activeRows);

  const quotas: AccountQuota[] = [];
  let poolToday = 0;
  for (const account of accounts) {
    const active = activeById.get(account.id) ?? 0;
    if (isNearSellingLimit(account.sellingLimitQty, active)) {
      await notifyLimitReachedOncePerDay(account).catch(() => false);
      continue;
    }
    const today = todayById.get(account.id) ?? 0;
    const { cap, source } = effectiveDailyCap(account, user.uploadDailyLimit);
    const pooled = source === "user";
    if (pooled) poolToday += today;
    const remaining = accountUploadQuota({
      storeRemaining: await storeRemaining(user.id, account),
      dailyRemaining: pooled ? Number.POSITIVE_INFINITY : Math.max(0, cap - today),
      limitQty: account.sellingLimitQty,
      activeListings: active,
    });
    if (remaining > 0) quotas.push({ accountId: account.id, remaining, pooled });
  }
  return { quotas, poolToday };
}

async function processForUser(userId: string): Promise<void> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || !user.autoUploadEnabled) return;

  // Kullanıcının TÜM aktif eBay mağazaları — eskiden sadece ilk bağlanan
  // mağazaya yükleniyordu; sonradan bağlanan mağazalar hiç ürün almıyordu.
  const allAccounts = await prisma.ebayAccount.findMany({
    where: { userId, isActive: true },
    orderBy: { createdAt: "asc" },
  });
  // Kapalı pazar (Avrupa/DE) mağazaları atlanır — kod yolu silinmedi, yalnız listeden çıkınca açılır
  const accounts = allAccounts.filter((a) => !isMarketplaceDisabled(a.marketplace));
  if (accounts.length === 0 || isMarketplaceDisabled(user.uploadEbaySite)) {
    await prisma.autoUploadLog.create({
      data: {
        userId,
        status: "failed",
        errorMessage:
          allAccounts.length > 0 || isMarketplaceDisabled(user.uploadEbaySite)
            ? MARKETPLACE_DISABLED_MESSAGE
            : "Aktif eBay mağazası yok",
      },
    });
    return;
  }

  // Mağaza başına kalan kota (paket + günlük tavan + eBay limit odası);
  // ürünler mağazalar arasında sırayla dağıtılır.
  // Günlük tavan: mağazada elle/önerilen değer varsa MAĞAZA bazlı, yoksa kullanıcının
  // uploadDailyLimit'i tüm "ortak havuz" mağazaları için birlikte uygulanır (eski davranış).
  const { quotas, poolToday } = await buildQuotas(user, accounts);
  let poolLeft = Math.max(0, user.uploadDailyLimit - poolToday);
  const ownSum = quotas.filter((q) => !q.pooled).reduce((sum, q) => sum + q.remaining, 0);
  const pooledSum = quotas.filter((q) => q.pooled).reduce((sum, q) => sum + q.remaining, 0);
  const remaining = ownSum + Math.min(poolLeft, pooledSum);

  if (remaining <= 0) {
    await prisma.autoUploadLog.create({
      data: { userId, status: "success", productsUploaded: 0, errorMessage: "Limit dolu" },
    });
    return;
  }

  // MÜNHASIRLIK: bir ürün YALNIZ BİR mağazaya yüklenir. Herhangi bir
  // kullanıcıda kapatılmamış listing'i olan ASIN havuzdan düşer — müşteriler
  // aynı ürünle eBay'de birbiriyle rekabet etmez. (Listing "ended" olursa
  // ASIN yeniden boşa çıkar ve başka mağazaya gidebilir.)
  const taken = await prisma.listing.findMany({
    where: { status: { not: "ended" } },
    select: { product: { select: { asin: true } } },
  });
  const takenAsins = new Set(taken.map((l) => l.product?.asin).filter(Boolean) as string[]);

  // Filtrelere uyan depo ürünleri.
  // "Son X günde satılmış" (uploadSoldWithinDays): DepotProduct.lastSoldAt
  // Radar'ın snapshot deltasından gelir — dün gerçekten satılan ürünü bugün
  // listelemek sipariş olasılığını en çok artıran sinyaldir (sıcak ürün).
  const soldCutoff = user.uploadSoldWithinDays
    ? new Date(Date.now() - user.uploadSoldWithinDays * 24 * 3600 * 1000)
    : null;
  const candidates = await prisma.depotProduct.findMany({
    where: {
      status: "active",
      amazonMarket: user.uploadSourceMarket,
      amazonPrice: { not: null, gte: user.uploadMinAmazonPrice, lte: user.uploadMaxAmazonPrice },
      ...(soldCutoff ? { lastSoldAt: { gte: soldCutoff } } : {}),
    },
    // En iyi ürün önce: kâr × talep skoru (rankScore), eşitse en yeni eklenen.
    orderBy: [{ rankScore: "desc" }, { createdAt: "desc" }],
    take: remaining * 3, // owned filtrelemesi için fazladan al
  });

  let uploaded = 0;
  let skipped = 0;
  let i = 0;
  let turn = 0; // mağazalar arası sıra (round-robin)
  for (const depot of candidates) {
    if (uploaded >= remaining) break;
    if (takenAsins.has(depot.asin)) { skipped++; continue; }
    // Kotası kalan sıradaki mağaza
    const open = quotas.filter((q) => q.remaining > 0 && (!q.pooled || poolLeft > 0));
    if (open.length === 0) break;
    const quota = open[turn % open.length];

    // Depo ürününü Product'a yansıt (publish pipeline Product kullanır)
    const product = await prisma.product.upsert({
      where: { asin: depot.asin },
      create: {
        asin: depot.asin,
        title: depot.title,
        imageUrl: depot.imageUrl,
        category: depot.category,
        amazonMarket: depot.amazonMarket,
        amazonPrice: depot.amazonPrice,
        ebayFeeRate: depot.ebayFeeRate,
        status: "active",
        pollTier: "normal",
      },
      update: {},
    });

    // Zaten HERHANGİ BİR mağazada listesi var mı? (yarış koruması — münhasırlık)
    const dupe = await prisma.listing.findFirst({
      where: { productId: product.id, status: { not: "ended" } },
      select: { id: true },
    });
    if (dupe) { skipped++; continue; }

    await prisma.listing.create({
      data: {
        userId,
        productId: product.id,
        ebayAccountId: quota.accountId,
        ebaySite: user.uploadEbaySite,
        marginPct: user.uploadProfitMarginPct,
        currentQty: user.uploadQuantity,
        status: "active",
        publishStage: "pending_publish",
      },
    });

    // Amazon verisi çek + eBay'e yayınla (staggered)
    await pollProductQueue.add(
      "poll-product",
      { productId: product.id },
      { delay: i * 1500, jobId: `auto-poll-${userId}-${product.id}-${Date.now()}` }
    );

    // Aynı çalıştırmada sonraki kullanıcılar bu ASIN'i almasın (münhasırlık)
    takenAsins.add(depot.asin);
    quota.remaining--;
    if (quota.pooled) poolLeft--;
    turn++;
    uploaded++;
    i++;
  }

  await prisma.autoUploadLog.create({
    data: {
      userId,
      status: uploaded > 0 ? "success" : candidates.length === 0 ? "success" : "partial",
      productsUploaded: uploaded,
      productsSkipped: skipped,
      productsChecked: candidates.length,
      errorMessage: candidates.length === 0
        ? `Filtrelere uyan ürün yok (pazar: ${user.uploadSourceMarket}, fiyat: $${user.uploadMinAmazonPrice}–$${user.uploadMaxAmazonPrice}${soldCutoff ? ", son " + user.uploadSoldWithinDays + " gün" : ""})`
        : null,
    },
  });
}

/**
 * "Şimdi Çalıştır" (userId verilir) HER ZAMAN çalışır — zamanlama kontrolü
 * SADECE toplu (tüm kullanıcılar) modda uygulanır. Kullanıcının kendi
 * uploadSchedule/uploadScheduleHour tercihi + AutoUploadLog'daki en son
 * çalıştırma zamanı karşılaştırılır (bkz. lib/auto-upload-schedule.ts —
 * bu ayar daha önce sadece kaydediliyordu, hiç okunmuyordu).
 */
async function dueForScheduledRun(
  userId: string,
  schedule: string,
  scheduleHour: number
): Promise<boolean> {
  const lastLog = await prisma.autoUploadLog.findFirst({
    where: { userId },
    orderBy: { ranAt: "desc" },
    select: { ranAt: true },
  });
  return shouldRunScheduledUpload(
    schedule as AutoUploadSchedule,
    scheduleHour,
    lastLog?.ranAt ?? null,
    new Date()
  );
}

async function processEbayAutoUpload(job: Job<EbayAutoUploadJobData>): Promise<void> {
  const { userId } = job.data;

  if (userId) {
    await processForUser(userId);
    return;
  }

  const candidates = await prisma.user.findMany({
    where: { autoUploadEnabled: true },
    select: { id: true, uploadSchedule: true, uploadScheduleHour: true },
  });

  const due: string[] = [];
  for (const u of candidates) {
    if (await dueForScheduledRun(u.id, u.uploadSchedule, u.uploadScheduleHour)) due.push(u.id);
  }

  await job.log(`${candidates.length} kullanıcıdan ${due.length}'i zamanlamasına göre çalışacak`);

  for (const id of due) {
    try {
      await processForUser(id);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[ebay-auto-upload] kullanıcı ${id} hata: ${msg}`);
      await prisma.autoUploadLog
        .create({ data: { userId: id, status: "failed", errorMessage: msg } })
        .catch(() => {});
    }
  }
}

export function createEbayAutoUploadWorker(connection: ConnectionOptions): Worker {
  const worker = new Worker<EbayAutoUploadJobData>(
    "ebay-auto-upload",
    processEbayAutoUpload,
    { connection, concurrency: 1 }
  );

  worker.on("completed", (job) => console.log(`[ebay-auto-upload] ✓ ${job.id}`));
  worker.on("failed", (job, err) =>
    console.error(`[ebay-auto-upload] ✗ ${job?.id} | ${err.message}`)
  );
  worker.on("error", (err) => console.error("[ebay-auto-upload] worker hatası:", err));

  return worker;
}
