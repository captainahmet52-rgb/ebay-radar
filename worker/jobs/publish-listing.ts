// publish-listing worker — yeni bir listing'i eBay'e API ile YAYINLAR.
// publishListing() aşamalıdır (inventory_item → offer → publish) ve idempotenttir:
// yarıda kalırsa bir sonraki denemede kaldığı aşamadan devam eder.
// Hata olursa publishListing zaten listing.lastEbayError'a yazar; panelde "yüklenmedi"
// olarak görünür. BullMQ birkaç kez retry eder (geçici eBay/token hataları için).
//
// AI görseller (SharkAPI) dakikalar sürer: MediaPendingError gelirse iş HATA sayılmaz,
// aynı ilan MEDIA_RETRY_DELAY_MS sonra yeniden kuyruğa girer (görsel modülü 2 saatte
// vazgeçip Amazon görseline düştüğü için döngü sonsuza gitmez).
// VeRO engeli kalıcıdır → UnrecoverableError (yeniden deneme yok).
import { Worker, Job, UnrecoverableError } from "bullmq";
import type { ConnectionOptions } from "bullmq";
import { publishListing } from "@/lib/ebay/inventory";
import { RetryLaterError, VeroBlockedError } from "@/lib/ebay/listing-content";
import { publishVariationGroup } from "@/lib/ebay/variations";
import { prisma } from "@/lib/prisma";
import { publishListingQueue, type PublishListingJobData } from "@/lib/queues";

const MEDIA_RETRY_DELAY_MS = 90_000;

async function processPublishListing(job: Job<PublishListingJobData>): Promise<void> {
  const { listingId, ebayAccountId } = job.data;
  try {
    // Varyasyon grubundaki üye tek başına yayınlanmaz — grup TEK ilan olarak çıkar
    const member = await prisma.listing.findUnique({
      where: { id: listingId },
      select: { variationGroupId: true },
    });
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
    if (err instanceof RetryLaterError) {
      await publishListingQueue.add(
        "publish-listing",
        { listingId, ebayAccountId },
        { delay: MEDIA_RETRY_DELAY_MS, jobId: `publish-listing-${listingId}-media-${Date.now()}` }
      );
      await job.log(`${err.message} — ${MEDIA_RETRY_DELAY_MS / 1000} sn sonra tekrar`);
      return;
    }
    if (err instanceof VeroBlockedError) throw new UnrecoverableError(err.message);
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
