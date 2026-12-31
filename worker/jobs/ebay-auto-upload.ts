// ebay-auto-upload worker — "bilmeyen adam" akışı.
// Oto-yükleme açık kullanıcılara, depodan (DepotProduct) MAĞAZA PROFİLİNE uyan ürünleri seçer
// (kategori profili + eBay satış fiyatı bandı + tema + fiyat stratejisi), Listing oluşturur ve
// poll-product kuyruğuna atar. poll-product güncel Amazon verisini çeker ve publish-listing ile
// eBay'e API'den YAYINLAR. Onay modu "manual" ise Listing "pending_approval" olarak hazırlanır,
// kuyruğa ATILMAZ — satıcı onaylayınca (src/lib/ebay/upload-approval.ts) yayın hattına girer.
// Limitler: mağaza productLimit (paket = mağaza) + günlük tavan (mağaza başına:
// elle dailyUploadLimit → eBay limitine göre recommendedDailyUpload → kullanıcının uploadDailyLimit'i;
// Hesap Kalkanı careful → yarısı, paused → 0) + eBay aylık satış limiti odası (adet VE tutar).
// Otomatik artış (autoIncreaseEnabled) günlük hedefi yalnız otomasyon çalışırken büyütür.
// Avrupa (EBAY_DE) şimdilik kapalı: o mağazalar atlanır.
import { Worker, Job } from "bullmq";
import type { ConnectionOptions } from "bullmq";
import type { EbayAccount, User } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { pollProductQueue, type EbayAutoUploadJobData } from "@/lib/queues";
import { storeAccessState, STORE_TRIAL_PRODUCT_LIMIT } from "@/lib/store-access";
import { shouldRunScheduledUpload, type AutoUploadSchedule } from "@/lib/auto-upload-schedule";
import { isMarketplaceDisabled, MARKETPLACE_DISABLED_MESSAGE } from "@/lib/ebay-markets";
import {
  accountUploadQuota,
  allocateEvenly,
  effectiveDailyCap,
  isNearSellingLimit,
  limitInListings,
  isShieldActive,
  UNCOUNTED_LISTING_STATUSES,
  DROPPED_BEFORE_PUBLISH_WHERE,
} from "@/lib/ebay/upload-plan";
import { notifyLimitReachedOncePerDay } from "@/lib/ebay/selling-limits";
import { isLimitPaused, limitPauseReason } from "@/lib/ebay/limit-pause";
import { reauthAutoUploadMessage } from "@/lib/ebay/reauth";
import { nextDailyTarget } from "@/lib/ebay/upload-strategy";
import { recentlyRotatedAsins } from "@/lib/listing-health/rotated-asins";
import {
  fetchStoreCandidates,
  resolvePricingParams,
  type CandidateContext,
  type DepotCandidate,
} from "@/lib/ebay/upload-candidates";
import { isProductOpenForStore, maxStoresPerProduct } from "@/lib/ebay/store-cap";
import { adFeeRate } from "@/lib/cross-market";
import { resolveMarginPct } from "@/lib/margin-tiers";
import { storeName } from "@/lib/store-name";

/** Onay modunda hazırlanan ilanların durumu (eBay'e GİTMEZ; limite sayılmaz, günlük tavana sayılır). */
const STATUS_PENDING_APPROVAL = "pending_approval";
const STAGGER_MS = 1500;
const MAX_DROPPED_PER_DAY = 30; // Yayın hattı toptan bozuksa her saat yeni ürün harcanmasın.

function startOfToday(): Date {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

/** Bu mağazaya en fazla kaç yeni ürün gidebilir (paket limiti + deneme limiti). */
async function storeRemaining(userId: string, account: EbayAccount): Promise<number> {
  // PAKET = MAĞAZA: ürün limiti bu mağazanın paketine özeldir (mağaza-başına).
  const storeListings = await prisma.listing.count({ where: { userId, ebayAccountId: account.id, status: { not: "ended" } } });
  let remaining = Math.max(0, account.productLimit - storeListings);
  // Deneme mağazasında mağaza başına 50 ürün
  if (storeAccessState(account) === "trial") {
    remaining = Math.min(remaining, Math.max(0, STORE_TRIAL_PRODUCT_LIMIT - storeListings));
  }
  return remaining;
}

interface AccountQuota {
  account: EbayAccount;
  remaining: number;
  /** true → kullanıcının ortak günlük havuzundan (uploadDailyLimit) düşer. */
  pooled: boolean;
}

/** accountId → adet haritası (tek groupBy; mağaza başına sorgu yok). */
function countMap(rows: { ebayAccountId: string | null; _count: { _all: number } }[]): Map<string, number> {
  return new Map(rows.filter((r) => r.ebayAccountId).map((r) => [r.ebayAccountId as string, r._count._all]));
}

/**
 * Otomatik günlük artış: yalnız otomasyon çalışırken, Hesap Kalkanı "normal" iken uygulanır.
 * Değişiklik (başlangıç noktası ya da yeni hedef) DB'ye yazılır; güncel mağaza satırı döner.
 */
async function applyAutoIncrease(account: EbayAccount, userDailyLimit: number): Promise<EbayAccount> {
  if (!account.autoIncreaseEnabled || isShieldActive(account.shieldMode)) return account;
  const current = account.dailyUploadLimit ?? account.recommendedDailyUpload ?? userDailyLimit;
  if (current < 1) return account;

  const next = nextDailyTarget(
    current,
    {
      enabled: true,
      everyDays: account.autoIncreaseEveryDays,
      mode: account.autoIncreaseMode === "multiply" ? "multiply" : "add",
      value: account.autoIncreaseValue,
      max: account.autoIncreaseMax,
    },
    account.autoIncreaseLastAt,
    new Date()
  );
  if (next.lastAt === undefined) return account;

  const data = { autoIncreaseLastAt: next.lastAt, ...(next.increased ? { dailyUploadLimit: next.target } : {}) };
  await prisma.ebayAccount.update({ where: { id: account.id }, data });
  return { ...account, ...data };
}

/**
 * Mağaza başına kota: paket/deneme + günlük tavan (kalkan dahil) + eBay limit odası (adet/tutar).
 * eBay limitine (%90) gelen mağaza ATLANIR ve satıcıya günde 1 kez haber verilir; Hesap Kalkanı
 * "paused" mağaza atlanır ve sebebi `notes`a yazılır (yükleme geçmişinde görünür).
 */
async function buildQuotas(
  user: User,
  accounts: EbayAccount[],
  notes: string[]
): Promise<{ quotas: AccountQuota[]; poolToday: number }> {
  const ids = accounts.map((a) => a.id);
  const [todayRows, activeRows] = await Promise.all([
    prisma.listing.groupBy({
      by: ["ebayAccountId"],
      where: { userId: user.id, ebayAccountId: { in: ids }, createdAt: { gte: startOfToday() }, NOT: DROPPED_BEFORE_PUBLISH_WHERE },
      _count: { _all: true },
    }),
    // eBay limitine yalnız eBay'e gitmiş/gidecek ilanlar sayılır (onay bekleyenler sayılmaz)
    prisma.listing.groupBy({
      by: ["ebayAccountId"],
      where: { ebayAccountId: { in: ids }, status: { notIn: [...UNCOUNTED_LISTING_STATUSES] } },
      _count: { _all: true },
      _sum: { currentQty: true },
      _avg: { currentPrice: true },
    }),
  ]);
  const todayById = countMap(todayRows);
  const activeById = countMap(activeRows);
  const avgById = new Map(activeRows.map((r) => [r.ebayAccountId, r._avg.currentPrice]));
  const listedQtyById = new Map(activeRows.map((r) => [r.ebayAccountId, r._sum.currentQty]));

  const quotas: AccountQuota[] = [];
  let poolToday = 0;
  for (const original of accounts) {
    if (original.shieldMode === "paused") {
      notes.push(`${storeName(original)}: Hesap Kalkanı yüklemeyi durdurdu${original.shieldReason ? ` (${original.shieldReason})` : ""}`);
      continue;
    }
    if (original.limitPausedUntil && isLimitPaused(original.limitPausedUntil)) {
      notes.push(`${storeName(original)}: ${limitPauseReason(original.limitPausedUntil)}`);
      continue;
    }
    const account = await applyAutoIncrease(original, user.uploadDailyLimit);
    const today = todayById.get(account.id) ?? 0;
    const usage = {
      limitQty: account.sellingLimitQty,
      limitAmount: account.sellingLimitAmount,
      limitQtyLeft: account.sellingLimitQtyLeft,
      limitAmountLeft: account.sellingLimitAmountLeft,
      activeListings: activeById.get(account.id) ?? 0,
      listedQty: listedQtyById.get(account.id),
      avgEbayPrice: avgById.get(account.id) ?? null,
      uploadedToday: today,
    };
    const eff = limitInListings(usage);
    if (isNearSellingLimit(eff.qty, eff.used)) {
      await notifyLimitReachedOncePerDay(account).catch(() => false);
      continue;
    }
    const { cap, source, shielded } = effectiveDailyCap(account, user.uploadDailyLimit);
    // Kalkan devredeyken ortak havuz yerine mağazaya özel (kısılmış) tavan uygulanır
    const pooled = source === "user" && !shielded;
    if (pooled) poolToday += today;
    const remaining = accountUploadQuota({
      storeRemaining: await storeRemaining(user.id, account),
      dailyRemaining: pooled ? Number.POSITIVE_INFINITY : Math.max(0, cap - today),
      ...usage,
      shieldMode: account.shieldMode,
      limitPausedUntil: account.limitPausedUntil,
    });
    if (shielded && remaining === 0) notes.push(`${storeName(account)}: Hesap Kalkanı (dikkatli mod) günlük tavanı yarıya indirdi`);
    if (remaining > 0) quotas.push({ account, remaining, pooled });
  }
  return { quotas, poolToday };
}

/** Depo ürününü Product'a yansıt (publish pipeline Product kullanır). */
function upsertProduct(depot: DepotCandidate) {
  return prisma.product.upsert({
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
}

interface StoreRunResult {
  uploaded: number;
  skipped: number;
  checked: number;
  /** Aday bulunamadı/yetmedi uyarısı (yükleme geçmişi notu). */
  shortfall: string | null;
}

/** Tek mağaza için aday seç + Listing oluştur (+ onay modunda kuyruğa atma). */
async function uploadForStore(args: {
  user: User;
  account: EbayAccount;
  take: number;
  ctx: CandidateContext;
  usedDepotIds: Set<string>;
  staggerIndex: number;
}): Promise<StoreRunResult> {
  const { user, account, take, ctx, usedDepotIds } = args;
  const manual = account.uploadApprovalMode === "manual";
  // Rotasyonla yakın zamanda (90 gün) kapatılan ASIN'ler aynı mağazaya hemen geri yüklenmez
  const excludeAsins = await recentlyRotatedAsins(account.id);
  const { candidates } = await fetchStoreCandidates({ profile: account, ctx, need: take, exclude: usedDepotIds, excludeAsins, storeId: account.id });

  let uploaded = 0;
  let skipped = 0;
  for (const depot of candidates) {
    const product = await upsertProduct(depot);

    // Yarış koruması: bu arada tavan doldu mu / bu mağazada zaten var mı?
    if (!(await isProductOpenForStore(product.id, account.id, ctx.ebaySite, maxStoresPerProduct()))) { skipped++; continue; }

    await prisma.listing.create({
      data: {
        userId: user.id,
        productId: product.id,
        ebayAccountId: account.id,
        ebaySite: user.uploadEbaySite,
        marginPct: resolveMarginPct(user, depot.amazonPrice) ?? user.uploadProfitMarginPct,
        currentQty: user.uploadQuantity,
        ...(manual
          ? { status: STATUS_PENDING_APPROVAL, publishStage: "awaiting_approval", currentPrice: depot.ebayPrice }
          : { status: "active", publishStage: "pending_publish" }),
      },
    });

    if (!manual) {
      // Amazon verisi çek + eBay'e yayınla (staggered)
      await pollProductQueue.add(
        "poll-product",
        { productId: product.id },
        { delay: (args.staggerIndex + uploaded) * STAGGER_MS, jobId: `auto-poll-${user.id}-${product.id}-${Date.now()}` }
      );
    }
    uploaded++;
  }

  const lowOnCategory = account.uploadCategories.length > 0 && candidates.length < take;
  return {
    uploaded,
    skipped,
    checked: candidates.length,
    shortfall: lowOnCategory
      ? `${storeName(account)}: seçili kategorilerde/fiyat bandında yalnız ${candidates.length} hazır ürün bulundu (istenen ${take})`
      : null,
  };
}

/** Havuz (ortak günlük limit) mağazalarına kalan hakkı eşit dağıtır; kendi tavanlı mağazalar tam alır. */
function planTakes(quotas: AccountQuota[], poolLeft: number): number[] {
  const pooledIdx = quotas.map((q, i) => (q.pooled ? i : -1)).filter((i) => i >= 0);
  const alloc = allocateEvenly(pooledIdx.map((i) => quotas[i].remaining), poolLeft);
  return quotas.map((q, i) => (q.pooled ? alloc[pooledIdx.indexOf(i)] : q.remaining));
}

async function processForUser(userId: string, topUp = false): Promise<void> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || !user.autoUploadEnabled) return;

  // Kullanıcının TÜM aktif eBay mağazaları — eskiden sadece ilk bağlanan
  // mağazaya yükleniyordu; sonradan bağlanan mağazalar hiç ürün almıyordu.
  const allAccounts = await prisma.ebayAccount.findMany({
    where: { userId, isActive: true },
    orderBy: { createdAt: "asc" },
  });
  // Kapalı pazar (Avrupa/DE) mağazaları atlanır — kod yolu silinmedi, yalnız listeden çıkınca açılır
  // Bağlantısı kopmuş (refresh token ölü) mağazalar atlanır — ölü mağazaya yeni ilan basılmaz.
  const reauthNotes = allAccounts.filter((a) => a.needsReauth).map((a) => reauthAutoUploadMessage(storeName(a)));
  const accounts = allAccounts.filter((a) => !a.needsReauth && !isMarketplaceDisabled(a.marketplace));
  if (accounts.length === 0 || isMarketplaceDisabled(user.uploadEbaySite)) {
    if (topUp) return;
    const onlyReauthLeft = reauthNotes.length > 0 && !isMarketplaceDisabled(user.uploadEbaySite) &&
      allAccounts.every((a) => a.needsReauth || isMarketplaceDisabled(a.marketplace));
    await prisma.autoUploadLog.create({
      data: {
        userId,
        status: "failed",
        errorMessage: onlyReauthLeft
          ? reauthNotes.join(" | ")
          : allAccounts.length > 0 || isMarketplaceDisabled(user.uploadEbaySite)
            ? MARKETPLACE_DISABLED_MESSAGE
            : "Aktif eBay mağazası yok",
      },
    });
    return;
  }

  // Mağaza başına kalan kota (paket + günlük tavan + eBay limit odası);
  // Günlük tavan: mağazada elle/önerilen değer varsa MAĞAZA bazlı, yoksa kullanıcının
  // uploadDailyLimit'i tüm "ortak havuz" mağazaları için birlikte uygulanır (eski davranış).
  const notes: string[] = [...reauthNotes];
  const { quotas, poolToday } = await buildQuotas(user, accounts, notes);
  const poolLeft = Math.max(0, user.uploadDailyLimit - poolToday);
  const takes = planTakes(quotas, poolLeft);

  if (takes.every((t) => t <= 0)) {
    if (topUp) return;
    await prisma.autoUploadLog.create({
      data: { userId, status: "success", productsUploaded: 0, errorMessage: ["Limit dolu", ...notes].join(" | ") },
    });
    return;
  }

  // ÜRÜN TAVANI: bir ürün (ASIN, eBay pazarı başına) en fazla DEPOT_MAX_STORES_PER_PRODUCT (varsayılan 5)
  // mağazada yayında olur; dolu ürünler havuzdan düşer, daha az mağazada olanlar öne alınır (aday sayfaları
  // tek gruplu sorguyla sayılır — tüm liste belleğe alınmaz). Aynı çalıştırmada mağazalar birbirinin
  // ürününü almasın diye usedDepotIds paylaşılır.
  const ctx: CandidateContext = {
    market: user.uploadSourceMarket,
    minAmazon: user.uploadMinAmazonPrice,
    maxAmazon: user.uploadMaxAmazonPrice,
    maxDeliveryDays: user.uploadMaxDeliveryDays,
    soldWithinDays: user.uploadSoldWithinDays,
    pricing: await resolvePricingParams(user),
    ebaySite: user.uploadEbaySite,
    userId: user.id,
  };
  const usedDepotIds = new Set<string>();
  const total: StoreRunResult = { uploaded: 0, skipped: 0, checked: 0, shortfall: null };
  for (let i = 0; i < quotas.length; i++) {
    if (takes[i] <= 0) continue;
    const r = await uploadForStore({
      user,
      account: quotas[i].account,
      take: takes[i],
      // Reklam oranı mağazaya özel; kur ve diğer girdiler ortak
      ctx: { ...ctx, pricing: { ...ctx.pricing, extraRate: ctx.pricing.extraRate + adFeeRate(quotas[i].account) } },
      usedDepotIds,
      staggerIndex: total.uploaded,
    });
    total.uploaded += r.uploaded;
    total.skipped += r.skipped;
    total.checked += r.checked;
    if (r.shortfall) notes.push(r.shortfall);
  }

  if (topUp && total.uploaded === 0) return;

  await prisma.autoUploadLog.create({
    data: {
      userId,
      status: total.uploaded > 0 ? "success" : total.checked === 0 ? "success" : "partial",
      productsUploaded: total.uploaded,
      productsSkipped: total.skipped,
      productsChecked: total.checked,
      errorMessage: [topUp && total.uploaded > 0 ? "Tamamlama: düşen ürünlerin yerine yüklendi" : null,
        total.checked === 0
          ? [
              `Filtrelere uyan ürün yok (pazar: ${user.uploadSourceMarket}, fiyat: $${user.uploadMinAmazonPrice}–$${user.uploadMaxAmazonPrice}${user.uploadSoldWithinDays ? ", son " + user.uploadSoldWithinDays + " gün" : ""})`,
              ...notes,
            ].join(" | ")
          : notes.length > 0
            ? notes.join(" | ")
            : null].filter(Boolean).join(" | ") || null,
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
async function lastRunAt(userId: string): Promise<Date | null> {
  const lastLog = await prisma.autoUploadLog.findFirst({
    where: { userId },
    orderBy: { ranAt: "desc" },
    select: { ranAt: true },
  });
  return lastLog?.ranAt ?? null;
}

function dueForScheduledRun(
  schedule: string,
  scheduleHour: number,
  lastAt: Date | null
): boolean {
  return shouldRunScheduledUpload(
    schedule as AutoUploadSchedule,
    scheduleHour,
    lastAt,
    new Date()
  );
}

export async function processEbayAutoUpload(job: Job<EbayAutoUploadJobData>): Promise<void> {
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
  const dueSet = new Set<string>();
  const lastRuns = new Map<string, Date | null>();
  for (const u of candidates) {
    const lastAt = await lastRunAt(u.id);
    lastRuns.set(u.id, lastAt);
    if (dueForScheduledRun(u.uploadSchedule, u.uploadScheduleHour, lastAt)) { due.push(u.id); dueSet.add(u.id); }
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

  const dropped = await prisma.listing.groupBy({
    by: ["userId"],
    where: { userId: { in: candidates.map((u) => u.id) }, createdAt: { gte: startOfToday() }, ...DROPPED_BEFORE_PUBLISH_WHERE },
    _count: { _all: true },
  });
  const scheduleByUser = new Map(candidates.map((u) => [u.id, u.uploadSchedule]));
  for (const row of dropped) {
    if (dueSet.has(row.userId) || row._count._all < 1 || row._count._all > MAX_DROPPED_PER_DAY) continue;
    const schedule = scheduleByUser.get(row.userId);
    if (schedule !== "daily" && schedule !== "weekly") continue;
    const lastAt = lastRuns.get(row.userId) ?? null;
    if (!lastAt || lastAt < startOfToday()) continue;
    try { await processForUser(row.userId, true); }
    catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[ebay-auto-upload] tamamlama ${row.userId} hata: ${msg}`);
      await prisma.autoUploadLog.create({ data: { userId: row.userId, status: "failed", errorMessage: msg } }).catch(() => {});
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
