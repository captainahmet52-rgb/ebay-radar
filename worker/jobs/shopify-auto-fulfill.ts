// shopify-auto-fulfill worker — 15 dakikada bir:
//   1) Otomatik sipariş AÇIK mağazalarda, açıldıktan SONRA gelen, ödenmiş ve stok
//      sorunu olmayan siparişleri "pending" işaretle (öncekiler satıcının elinde).
//   2) pending / awaiting_balance siparişleri CJ'den ver (src/lib/cj/auto-fulfill.ts).
//      Sıra son denemeye göre döner (takılan sipariş kuyruğu tıkamasın); 7 günü geçen
//      ya da mağazası kapanan/otomatik siparişi kapatılan → manual (satıcı baksın).
//   3) Belirsiz (unknown) ve takılı kalmış (placing) siparişleri CJ'deki gerçek
//      duruma göre düzelt — çift sipariş / kayıp para olmasın.
//   4) Verilmiş siparişlerin takip numarası geldiyse Shopify'da "gönderildi" yap.
import { Worker, Job } from "bullmq";
import type { ConnectionOptions } from "bullmq";
import { prisma } from "@/lib/prisma";
import { isCjConfigured } from "@/lib/cj/client";
import {
  placeAutoFulfillOrder,
  reconcileAutoFulfillOrder,
  syncAutoFulfillTracking,
} from "@/lib/cj/auto-fulfill";
import { notifyAutoFulfillAttention } from "@/lib/admin-notify";
import type { ShopifyAutoFulfillJobData } from "@/lib/queues";

// CJ hız limiti 1 istek/sn: sipariş başına ~4-5 çağrı → 20 sipariş ≈ 2 dk.
// Kalanlar bir sonraki turda devam eder.
const PLACE_BATCH = 20;
const RECONCILE_BATCH = 20;
const TRACKING_BATCH = 60;
/** "placing" bu kadar süredir değişmediyse yarıda kalmış sayılır (tur ~5 dk sürer). */
const STUCK_PLACING_MS = 30 * 60 * 1000;
/** Bu kadar gündür verilemeyen sipariş elle verilmeye bırakılır (müşteri bekliyor). */
const QUEUE_MAX_DAYS = 7;
/** Bu kadar saattir belirsiz kalan sipariş için admin uyarılır. */
const STUCK_ALERT_HOURS = 6;
const QUEUED_STATUSES = ["pending", "awaiting_balance"];
/** Takip numarası bu kadar sık sorulur (CJ kotası boşa harcanmasın). */
const TRACKING_RECHECK_MS = 3 * 60 * 60 * 1000;

type Log = (msg: string) => void;

function errText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function markNewOrders(log: Log): Promise<void> {
  const accounts = await prisma.shopifyAccount.findMany({
    where: {
      autoFulfillEnabled: true,
      autoFulfillEnabledAt: { not: null },
      uninstalledAt: null,
      accessTokenEncrypted: { not: null },
    },
    select: { id: true, autoFulfillEnabledAt: true },
  });

  let marked = 0;
  for (const acc of accounts) {
    const res = await prisma.shopifyOrder.updateMany({
      where: {
        shopifyAccountId: acc.id,
        autoFulfillStatus: null,
        shopifyCreatedAt: { gte: acc.autoFulfillEnabledAt as Date },
        financialStatus: "PAID",
        fulfillmentStatus: "UNFULFILLED",
        // Açık stok sorunu olan sipariş stok dönünce gelir; "resolved" = satıcı kendisi
        // çözdü (elle vermiş olabilir) → otomatik verilmez
        OR: [{ stockIssueStatus: null }, { stockIssueStatus: "restocked" }],
      },
      data: { autoFulfillStatus: "pending" },
    });
    marked += res.count;
  }
  if (marked > 0) log(`Otomatik sipariş kuyruğuna ${marked} yeni sipariş eklendi`);
}

/** Sırada kalamayacak siparişleri elle verilmeye bırakır (Shopify/CJ çağrısı yapmadan). */
async function releaseStaleQueue(log: Log): Promise<void> {
  const cutoff = new Date(Date.now() - QUEUE_MAX_DAYS * 24 * 60 * 60 * 1000);
  // Satıcının zarar onayını bekleyenler de süresiz beklemez
  const tooOld = await prisma.shopifyOrder.updateMany({
    where: { autoFulfillStatus: { in: [...QUEUED_STATUSES, "loss_review"] }, shopifyCreatedAt: { lt: cutoff } },
    data: {
      autoFulfillStatus: "manual",
      autoFulfillError: `${QUEUE_MAX_DAYS} gün içinde otomatik verilemedi — siparişi elle ver`,
    },
  });
  const accountOff = await prisma.shopifyOrder.updateMany({
    where: {
      autoFulfillStatus: { in: QUEUED_STATUSES },
      shopifyAccount: { OR: [{ autoFulfillEnabled: false }, { uninstalledAt: { not: null } }, { accessTokenEncrypted: null }] },
    },
    data: { autoFulfillStatus: "manual", autoFulfillError: "Otomatik sipariş kapatıldı ya da mağaza bağlantısı yok" },
  });
  const total = tooOld.count + accountOff.count;
  if (total > 0) log(`${total} sipariş elle verilmeye bırakıldı (${tooOld.count} süre doldu, ${accountOff.count} mağaza kapalı)`);
}

async function placePending(log: Log): Promise<void> {
  const orders = await prisma.shopifyOrder.findMany({
    where: { autoFulfillStatus: { in: QUEUED_STATUSES } },
    select: { id: true, name: true },
    // Hiç denenmemiş önce, sonra en eski deneme — başarısız tekrarlar kuyruğu tıkamaz
    orderBy: [{ autoFulfillAttemptAt: { sort: "asc", nulls: "first" } }, { shopifyCreatedAt: "asc" }],
    take: PLACE_BATCH,
  });
  if (orders.length === 0) return;

  const counts: Record<string, number> = {};
  for (const o of orders) {
    let result: string;
    try {
      result = await placeAutoFulfillOrder(o.id, log);
    } catch (err) {
      // Beklenmeyen hata (DB vb.) — sipariş "placing"de kalabilir; reconcile teyit eder
      result = "error";
      log(`Sipariş verilemedi (${o.name}): ${errText(err)}`);
    }
    counts[result] = (counts[result] ?? 0) + 1;
  }
  log(`Otomatik sipariş: ${orders.length} denendi | ${JSON.stringify(counts)}`);
}

async function reconcileUncertain(log: Log): Promise<void> {
  const stuckBefore = new Date(Date.now() - STUCK_PLACING_MS);
  const orders = await prisma.shopifyOrder.findMany({
    where: {
      OR: [
        { autoFulfillStatus: "unknown" },
        { autoFulfillStatus: "placing", autoFulfillAttemptAt: { lt: stuckBefore } },
      ],
    },
    select: { id: true, userId: true, name: true, shopifyCreatedAt: true },
    orderBy: { autoFulfillAttemptAt: { sort: "asc", nulls: "first" } },
    take: RECONCILE_BATCH,
  });

  const alertBefore = Date.now() - STUCK_ALERT_HOURS * 60 * 60 * 1000;
  for (const o of orders) {
    let result: string;
    try {
      // Her geçişte damgala: çözülemeyenler sıranın sonuna gider, diğerlerini tıkamaz
      await prisma.shopifyOrder.update({ where: { id: o.id }, data: { autoFulfillAttemptAt: new Date() } });
      result = await reconcileAutoFulfillOrder(o.id, log);
      log(`Belirsiz sipariş kontrol edildi (${o.name}): ${result}`);
    } catch (err) {
      result = "error";
      log(`Reconcile hatası (${o.name}): ${errText(err)}`);
    }
    if ((result === "unknown" || result === "error") && o.shopifyCreatedAt.getTime() < alertBefore) {
      await notifyAutoFulfillAttention(
        o.userId,
        o.name,
        `${STUCK_ALERT_HOURS}+ saattir CJ durumu netleşmedi — CJ panelinden siparişi kontrol edin`
      ).catch(() => {});
    }
  }
}

async function syncTracking(log: Log): Promise<void> {
  const recheckBefore = new Date(Date.now() - TRACKING_RECHECK_MS);
  const orders = await prisma.shopifyOrder.findMany({
    where: {
      autoFulfillStatus: "placed",
      cjOrderId: { not: null },
      OR: [{ autoFulfillAttemptAt: null }, { autoFulfillAttemptAt: { lt: recheckBefore } }],
    },
    select: { id: true, name: true },
    orderBy: { autoFulfillAttemptAt: "asc" },
    take: TRACKING_BATCH,
  });

  let shipped = 0;
  for (const o of orders) {
    try {
      // Son kontrol zamanı — bir sonraki sorgu sırası buna göre (en eski önce)
      await prisma.shopifyOrder.update({ where: { id: o.id }, data: { autoFulfillAttemptAt: new Date() } });
      if ((await syncAutoFulfillTracking(o.id, log)) === "shipped") shipped += 1;
    } catch (err) {
      log(`Takip numarası alınamadı (${o.name}): ${errText(err)}`);
    }
  }
  if (orders.length > 0) log(`Takip: ${orders.length} kontrol | ${shipped} kargoya verildi`);
}

async function processShopifyAutoFulfill(job: Job<ShopifyAutoFulfillJobData>): Promise<void> {
  const log: Log = (msg) => void job.log(msg);
  if (!isCjConfigured()) {
    log("CJ_API_KEY tanımlı değil — atlandı");
    return;
  }
  // Sıra: önce belirsizleri netleştir (aynı siparişi tekrar vermeden önce), sonra yeniler
  await reconcileUncertain(log);
  await markNewOrders(log);
  await releaseStaleQueue(log);
  await placePending(log);
  await syncTracking(log);
}

export function createShopifyAutoFulfillWorker(connection: ConnectionOptions): Worker {
  const worker = new Worker<ShopifyAutoFulfillJobData>("shopify-auto-fulfill", processShopifyAutoFulfill, {
    connection,
    concurrency: 1, // aynı sipariş iki turda paralel işlenmesin
    lockDuration: 20 * 60 * 1000,
  });

  worker.on("completed", (job) => console.log(`[shopify-auto-fulfill] ✓ ${job.id}`));
  worker.on("failed", (job, err) => console.error(`[shopify-auto-fulfill] ✗ ${job?.id} | ${err.message}`));
  worker.on("error", (err) => console.error("[shopify-auto-fulfill] worker hatası:", err));

  return worker;
}
