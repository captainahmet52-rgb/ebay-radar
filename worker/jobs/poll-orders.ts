// poll-orders worker — bir EbayAccount'un yeni siparişlerini çeker,
// DB'ye Order kaydı oluşturur ve her birini verify-order kuyruğuna ekler.
//
// Akış:
//   1. EbayAccount'un en son Order'ının createdAt'i (lastOrderPollAt) bulunur
//   2. getNewOrders(ebayAccountId, lastOrderPollAt) ile NOT_STARTED siparişler çekilir
//   3. Her sipariş için: listing SKU/listingId ile bulunur, yoksa atlanır
//   4. ebayOrderId DB'de zaten varsa atlanır (idempotent)
//   5. Yoksa Order (fulfillmentStatus: "pending") oluşturulup verify-order'a eklenir
//
// Güvenlik: token/secret loglanmaz. Tek siparişin hatası diğerlerini durdurmaz.

import { Worker, Job } from "bullmq";
import type { ConnectionOptions } from "bullmq";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getNewOrders, type EbayOrder } from "@/lib/ebay/fulfillment";
import { verifyOrderQueue } from "@/lib/queues";
import { notifyUserTelegram } from "@/lib/telegram";
import type { PollOrdersJobData } from "@/lib/queues";
import { recomputeOrderProfit } from "@/lib/orders/real-profit";

// Webhook'un yarattığı siparişin ücret bilgisi dolsun diye geriye bakılan süre
// shortcut: tek sayfa (200) okunuyor, 48 saatte 200'den fazla bekleyen sipariş olursa sayfalama ekle
const FILL_LOOKBACK_MS = 48 * 3600_000;

type ExistingOrder = {
  id: string;
  soldPrice: number | null;
  ebayFeeActual: number | null;
  soldViaAd: boolean | null;
  adRatePct: number | null;
};

/** Var olan siparişte yalnız boş kalan ücret alanlarını doldurur; bir şey yazıldıysa kârı yeniler. */
async function fillFeeInfo(order: ExistingOrder, ebayOrder: EbayOrder, accountAdRate: number | null): Promise<void> {
  const soldPrice = Number.parseFloat(ebayOrder.totalAmount ?? "");
  const viaAd = order.soldViaAd ?? ebayOrder.soldViaAd ?? null;
  const fills = {
    soldPrice: order.soldPrice == null && Number.isFinite(soldPrice) ? soldPrice : null,
    ebayFeeActual: order.ebayFeeActual == null ? (ebayOrder.marketplaceFee ?? null) : null,
    soldViaAd: order.soldViaAd == null ? (ebayOrder.soldViaAd ?? null) : null,
    adRatePct: order.adRatePct == null && viaAd ? accountAdRate : null,
  };
  let written = 0;
  for (const [field, value] of Object.entries(fills)) {
    if (value == null) continue;
    // Alan hâlâ boşsa yaz (eşzamanlı poll/webhook ezilmesin)
    const res = await prisma.order.updateMany({ where: { id: order.id, [field]: null }, data: { [field]: value } });
    written += res.count;
  }
  if (written > 0) await recomputeOrderProfit(order.id);
}

/**
 * Bir eBay siparişinin lineItem'larından eşleşen Listing'i bulur.
 * Önce ebaySku, sonra ebayListingId üzerinden eşler.
 */
async function findListing(
  ebayAccountId: string,
  ebayOrder: EbayOrder
): Promise<{ id: string; userId: string; productId: string } | null> {
  const skus = ebayOrder.lineItems
    .map((li) => li.sku)
    .filter((s): s is string => typeof s === "string" && s.length > 0);

  const listingIds = ebayOrder.lineItems
    .map((li) => li.listingId)
    .filter((l): l is string => typeof l === "string" && l.length > 0);

  const select = { id: true, userId: true, productId: true } as const;

  // ÖNCE SKU: varyasyonlu ilanda (renk/beden) birden çok Listing aynı eBay ilan
  // ID'sini paylaşır — doğru varyant yalnız SKU ile bulunur. İlan ID'si son çare.
  if (skus.length > 0) {
    const bySku = await prisma.listing.findFirst({
      where: { ebayAccountId, ebaySku: { in: skus } },
      select,
    });
    if (bySku) return bySku;
  }
  if (listingIds.length === 0) return null;
  return prisma.listing.findFirst({
    where: { ebayAccountId, ebayListingId: { in: listingIds } },
    select,
  });
}

async function processPollOrders(job: Job<PollOrdersJobData>): Promise<void> {
  const { ebayAccountId } = job.data;

  // 1. Bu hesabın en son siparişinin tarihini bul (delta polling).
  const account = await prisma.ebayAccount.findUnique({
    where: { id: ebayAccountId },
    select: { id: true, adRatePct: true },
  });

  if (!account) {
    throw new Error(`EbayAccount bulunamadı: ${ebayAccountId}`);
  }

  const lastOrder = await prisma.order.findFirst({
    where: { listing: { ebayAccountId } },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });

  const lastOrderPollAt = lastOrder?.createdAt;

  // 2. eBay'den yeni siparişleri çek.
  const since = lastOrderPollAt ? new Date(lastOrderPollAt.getTime() - FILL_LOOKBACK_MS) : undefined;
  const ebayOrders = await getNewOrders(ebayAccountId, since);

  await job.log(
    `${ebayOrders.length} NOT_STARTED sipariş alındı (since=${lastOrderPollAt?.toISOString() ?? "başlangıç"})`
  );

  let createdCount = 0;
  let skippedExisting = 0;
  let skippedNoListing = 0;

  // 3. Her siparişi işle — biri patlarsa diğerlerine devam et.
  for (const ebayOrder of ebayOrders) {
    try {
      // b. Aynı ebayOrderId zaten kayıtlıysa atla (idempotent).
      const existing = await prisma.order.findFirst({
        where: { ebayOrderId: ebayOrder.orderId },
        select: { id: true, soldPrice: true, ebayFeeActual: true, soldViaAd: true, adRatePct: true },
      });
      if (existing) {
        await fillFeeInfo(existing, ebayOrder, account.adRatePct);
        skippedExisting++;
        continue;
      }

      // Geriye bakış yalnız doldurma içindir: eski tarihli kayıtsız sipariş yaratılmaz
      if (lastOrderPollAt && ebayOrder.creationDate && Date.parse(ebayOrder.creationDate) < lastOrderPollAt.getTime()) {
        continue;
      }

      // a. Listing'i SKU veya listingId ile bul.
      const listing = await findListing(ebayAccountId, ebayOrder);
      if (!listing) {
        skippedNoListing++;
        console.warn(
          `[poll-orders] Eşleşen listing yok — atlanıyor: ebayOrder=${ebayOrder.orderId} account=${ebayAccountId}`
        );
        continue;
      }

      const soldPrice =
        ebayOrder.totalAmount !== undefined
          ? Number.parseFloat(ebayOrder.totalAmount)
          : null;

      // Kargo bildirimi için ilk satır kalemi ID'si (varsa)
      const ebayLineItemId = ebayOrder.lineItems.find((li) => li.lineItemId)?.lineItemId ?? null;
      const ship = ebayOrder.shipTo;

      // c. Order kaydı oluştur. managedStatus=awaiting_admin → admin sipariş havuzuna düşer.
      //    Eşzamanlı poll (concurrency>1) aynı siparişi aynı anda yakalayabilir; bu yüzden
      //    findFirst guard'a EK olarak (userId, ebayOrderId) benzersiz kısıtı vardır. Yarış
      //    durumunda ikinci create P2002 fırlatır → ikinci satır OLUŞMAZ, atlanır.
      let order: { id: string };
      try {
        order = await prisma.order.create({
          data: {
            userId: listing.userId,
            listingId: listing.id,
            ebayOrderId: ebayOrder.orderId,
            ebayLineItemId,
            soldPrice: Number.isFinite(soldPrice) ? soldPrice : null,
            ebayFeeActual: ebayOrder.marketplaceFee ?? null,
            soldViaAd: ebayOrder.soldViaAd ?? null,
            adRatePct: ebayOrder.soldViaAd ? account.adRatePct : null,
            fulfillmentStatus: "pending",
            managedStatus: "awaiting_admin",
            buyerUsername: ebayOrder.buyerUsername ?? null,
            // Alıcı adresi (PII — sadece admin görür)
            shipToName: ship?.name ?? null,
            shipToLine1: ship?.line1 ?? null,
            shipToLine2: ship?.line2 ?? null,
            shipToCity: ship?.city ?? null,
            shipToState: ship?.state ?? null,
            shipToZip: ship?.zip ?? null,
            shipToCountry: ship?.country ?? null,
            shipToPhone: ship?.phone ?? null,
          },
          select: { id: true },
        });
      } catch (createErr) {
        // Benzersiz kısıt ihlali (userId, ebayOrderId) → bu sipariş zaten var. Çift değil.
        if (
          createErr instanceof Prisma.PrismaClientKnownRequestError &&
          createErr.code === "P2002"
        ) {
          skippedExisting++;
          continue;
        }
        throw createErr;
      }

      // d. Satış sinyali: ürünü "son satış"la işaretle + sık taramaya (hot) al.
      //    Satan ürün = canlı talep = oversell riski en yüksek → yakından izle.
      await prisma.product
        .update({
          where: { id: listing.productId },
          data: { lastSoldAt: new Date(), pollTier: "hot" },
        })
        .catch(() => {});

      // e. verify-order kuyruğuna ekle.
      await verifyOrderQueue.add("verify-order", { orderId: order.id });

      // f. Telegram: yeni satış bildirimi (bağlıysa; hata akışı durdurmaz, adres/PII yok)
      const priceText = typeof soldPrice === "number" && Number.isFinite(soldPrice) ?` — $${soldPrice.toFixed(2)}` : "";
      await notifyUserTelegram(
        listing.userId,
        `🛒 Yeni eBay satışı${priceText}\nSipariş: ${ebayOrder.orderId}\nPanelden Amazon siparişini ver (eklenti → Oto Sipariş).`
      ).catch(() => false);

      createdCount++;
    } catch (err) {
      // Tek siparişin hatası diğerlerini durdurmaz — token/secret loglanmaz.
      const errMsg = err instanceof Error ? err.message : String(err);
      console.error(
        `[poll-orders] Sipariş işleme hatası: ebayOrder=${ebayOrder.orderId} | ${errMsg}`
      );
    }
  }

  // 4. Özet logla.
  await job.log(
    `Tamamlandı: oluşturulan=${createdCount} | mevcut=${skippedExisting} | listingsiz=${skippedNoListing}`
  );
}

export function createPollOrdersWorker(connection: ConnectionOptions): Worker {
  const worker = new Worker<PollOrdersJobData>(
    "poll-orders",
    processPollOrders,
    { connection, concurrency: 2 }
  );

  worker.on("completed", (job) => {
    console.log(
      `[poll-orders] ✓ Job tamamlandı: ${job.id} | account: ${job.data.ebayAccountId}`
    );
  });

  worker.on("failed", (job, err) => {
    console.error(
      `[poll-orders] ✗ Job başarısız: ${job?.id} | account: ${job?.data.ebayAccountId} | Hata: ${err.message}`
    );
  });

  worker.on("error", (err) => {
    console.error("[poll-orders] Worker hatası:", err);
  });

  return worker;
}
