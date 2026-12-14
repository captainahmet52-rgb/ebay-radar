// publish-listing worker — yeni bir listing'i eBay'e API ile YAYINLAR.
// publishListing() aşamalıdır (inventory_item → offer → publish) ve idempotenttir:
// yarıda kalırsa bir sonraki denemede kaldığı aşamadan devam eder.
// Hata olursa publishListing zaten listing.lastEbayError'a yazar; panelde "yüklenmedi"
// olarak görünür. BullMQ birkaç kez retry eder (geçici eBay/token hataları için).
//
// AI görseller (SharkAPI) dakikalar sürer: MediaPendingError gelirse iş HATA sayılmaz,
// aynı ilan MEDIA_RETRY_DELAY_MS sonra yeniden kuyruğa girer.
// AI içerik hazır değilse (anahtar yok / görsel ya da metin üretilemedi) ilan Amazon
// içeriğiyle YÜKLENMEZ: ContentHoldError → planHold'a göre gecikmeli tekrar; hak dolunca
// vazgeçilir ve sebep panelde görünür. Görseller üretilemediyse tekrar öncesi sıfırlanır.
// VeRO engeli kalıcıdır → UnrecoverableError (yeniden deneme yok).
import { Worker, Job, UnrecoverableError } from "bullmq";
import type { ConnectionOptions } from "bullmq";
import { publishListing } from "@/lib/ebay/inventory";
import {
  ContentHoldError,
  RetryLaterError,
  VeroBlockedError,
  missingAiKeys,
  missingKeysHold,
  planHold,
} from "@/lib/ebay/listing-content";
import { resetEbayImages } from "@/lib/ebay/listing-media";
import { publishVariationGroup } from "@/lib/ebay/variations";
import { EbayReauthRequiredError, reauthListingError } from "@/lib/ebay/reauth";
import { isStoreOperational } from "@/lib/ebay/listing-eligibility";
import { prisma } from "@/lib/prisma";
import { publishListingQueue, type PublishListingJobData } from "@/lib/queues";

const MEDIA_RETRY_DELAY_MS = 90_000;

async function setListingError(listingId: string, message: string): Promise<void> {
  await prisma.listing
    .update({ where: { id: listingId }, data: { lastEbayError: message.slice(0, 1000) } })
    .catch((err: unknown) => console.warn(`[publish-listing] hata yazılamadı ${listingId}:`, err));
}

async function holdListing(job: Job<PublishListingJobData>, err: ContentHoldError): Promise<void> {
  const { listingId, ebayAccountId } = job.data;
  const plan = planHold(err.kind, job.data.holds);
  if (plan.giveUp) {
    const msg = `Yüklenmedi — ${err.message.split(" — ")[0]}. Tekrar deneme hakkı doldu; sorunu giderip ilanı yeniden yayınla.`;
    await setListingError(listingId, msg);
    throw new UnrecoverableError(msg);
  }
  await setListingError(listingId, err.message);
  // Görseller üretilemediyse bir sonraki denemede baştan üretilsin
  if (err.kind === "images_failed" && err.productId) await resetEbayImages(err.productId);
  await publishListingQueue.add(
    "publish-listing",
    { listingId, ebayAccountId, holds: plan.holds },
    { delay: plan.delayMs, jobId: `publish-listing-${listingId}-hold-${Date.now()}` }
  );
  await job.log(`${err.message} — ${Math.round(plan.delayMs / 60000)} dk sonra tekrar`);
}

async function processPublishListing(job: Job<PublishListingJobData>): Promise<void> {
  const { listingId, ebayAccountId } = job.data;
  // Kapalı (abonelik ödenmedi) / bağlantısı kopuk mağazada yayın yapılmaz: eBay'e gitme, ilan
  // durumuna dokunma, hata sayma. Mağaza açılınca requeuePendingListings işi yeniden kuyruğa atar.
  const account = await prisma.ebayAccount.findUnique({
    where: { id: ebayAccountId },
    select: { isActive: true, needsReauth: true },
  });
  if (!isStoreOperational(account)) {
    await job.log(`Mağaza kapalı veya bağlantısı kopuk — yayın atlandı: listing=${listingId}`);
    return;
  }
  try {
    const member = await prisma.listing.findUnique({
      where: { id: listingId },
      select: { variationGroupId: true, publishStage: true },
    });
    // İçerik daha hazırlanmadıysa ve AI anahtarı yoksa eBay'e hiç gitmeden beklet
    if (member?.variationGroupId || !member?.publishStage) {
      const missing = missingAiKeys();
      if (missing.length) throw missingKeysHold(missing);
    }
    // Varyasyon grubundaki üye tek başına yayınlanmaz — grup TEK ilan olarak çıkar
    if (member?.variationGroupId) {
      const group = await publishVariationGroup(member.variationGroupId);
      await job.log(`Varyasyonlu ilan yayında: grup=${member.variationGroupId} → eBay ${group.listingId}`);
      return;
    }
    const result = await publishListing(ebayAccountId, listingId);
    await job.log(
      `Yayınlandı: listing=${listingId} → eBay listingId=${result.listingId} (SKU=${result.sku})`
    );
  } catch (err) {
    if (err instanceof ContentHoldError) return holdListing(job, err);
    if (err instanceof RetryLaterError) {
      await publishListingQueue.add(
        "publish-listing",
        { listingId, ebayAccountId, holds: job.data.holds },
        { delay: MEDIA_RETRY_DELAY_MS, jobId: `publish-listing-${listingId}-media-${Date.now()}` }
      );
      await job.log(`${err.message} — ${MEDIA_RETRY_DELAY_MS / 1000} sn sonra tekrar`);
      return;
    }
    if (err instanceof VeroBlockedError) throw new UnrecoverableError(err.message);
    if (err instanceof EbayReauthRequiredError) {
      // Bağlantı kopuk: yeniden denemek boşuna — retry harcama, sebebi ilanda göster.
      // Yeniden bağlanınca callback bekleyen ilanları kuyruğa geri atar.
      const msg = reauthListingError();
      await setListingError(listingId, msg);
      throw new UnrecoverableError(msg);
    }
    throw err;
  }
}

export function createPublishListingWorker(connection: ConnectionOptions): Worker {
  const worker = new Worker<PublishListingJobData>(
    "publish-listing",
    processPublishListing,
    {
      connection,
      concurrency: 3,
      // eBay API rate limit koruması
      limiter: { max: 5, duration: 1000 },
    }
  );

  worker.on("completed", (job) =>
    console.log(`[publish-listing] ✓ ${job.id} | listing: ${job.data.listingId}`)
  );
  worker.on("failed", (job, err) =>
    console.error(
      `[publish-listing] ✗ ${job?.id} | listing: ${job?.data.listingId} | ${err.message}`
    )
  );
  worker.on("error", (err) => console.error("[publish-listing] worker hatası:", err));

  return worker;
}
