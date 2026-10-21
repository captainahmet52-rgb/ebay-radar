// shopify-stock-issues worker — saatte bir:
//   1) Açık stok sorunları: stok döndüyse kapat, satıcının süresi (48 sa / uzatıldıysa
//      72 sa) dolduysa siparişi iptal + otomatik iade et (sahibin kararı, 2026-10-21).
//      Karışık siparişte (diğer kalemler gönderilebilir) iade YOK → manual_required.
//   2) Yarıda kalmış iadeleri Shopify'daki canlı durumla teyit et.
//   3) 14+ gündür duraklatılmış Shopify ürünlerini arşivle (vitrinde ölü ürün kalmasın).
import { Worker, Job } from "bullmq";
import type { ConnectionOptions } from "bullmq";
import { prisma } from "@/lib/prisma";
import { decryptToken } from "@/lib/crypto";
import { setShopifyProductStatus } from "@/lib/shopify/products";
import { reconcileStuckRefunds, refundStockIssueOrder } from "@/lib/shopify/stock-refund";
import { notifyStockManualRequired } from "@/lib/admin-notify";
import {
  ARCHIVE_PAUSED_AFTER_DAYS,
  OPEN_STOCK_ISSUE_STATUSES,
  decideOpenStockIssue,
  hasOutOfStockItem,
  isMixedStockOrder,
} from "@/lib/shopify/stock-issues";
import type { ShopifyStockIssuesJobData } from "@/lib/queues";

// Tek turda işlenecek üst sınırlar — kalan bir sonraki saatte devam eder
const ISSUE_BATCH = 200;
const ARCHIVE_BATCH = 100;

type Log = (msg: string) => void;

function depotIdsOf(lineItems: unknown): string[] {
  if (!Array.isArray(lineItems)) return [];
  return lineItems
    .map((li) => (li as { depotProductId?: unknown }).depotProductId)
    .filter((id): id is string => typeof id === "string");
}

/** Sistem dışı (depoya bağlı olmayan) kalem var mı? */
function hasUnlinkedItem(lineItems: unknown): boolean {
  if (!Array.isArray(lineItems)) return false;
  return lineItems.some((li) => typeof (li as { depotProductId?: unknown }).depotProductId !== "string");
}

async function processOpenIssues(log: Log): Promise<void> {
  const issues = await prisma.shopifyOrder.findMany({
    where: { stockIssueStatus: { in: [...OPEN_STOCK_ISSUE_STATUSES] } },
    select: {
      id: true,
      userId: true,
      name: true,
      lineItems: true,
      stockIssueStatus: true,
      stockIssueDeadline: true,
    },
    orderBy: { stockIssueDeadline: "asc" },
    take: ISSUE_BATCH,
  });
  if (issues.length === 0) return;

  // Tüm sorunların ürün stoklarını TEK sorguda çek (N+1 yok)
  const allDepotIds = [...new Set(issues.flatMap((i) => depotIdsOf(i.lineItems)))];
  const products = await prisma.amazonDepotProduct.findMany({
    where: { id: { in: allDepotIds } },
    select: { id: true, aliStockStatus: true },
  });
  const stockById = new Map(products.map((p) => [p.id, p.aliStockStatus]));

  const now = new Date();
  let restocked = 0;
  let refunded = 0;
  let handledOutside = 0;
  let manual = 0;
  let failed = 0;
  for (const issue of issues) {
    // Depodan silinmiş ürün "out" sayılır: kaynağı yok, gönderilemez
    const statuses = depotIdsOf(issue.lineItems).map((id) => stockById.get(id) ?? "out");
    const decision = decideOpenStockIssue(
      { deadline: issue.stockIssueDeadline },
      {
        stillOutOfStock: hasOutOfStockItem(statuses),
        mixed: isMixedStockOrder(statuses, hasUnlinkedItem(issue.lineItems)),
      },
      now
    );

    if (decision === "restocked") {
      // Durum bu arada değişmediyse kapat (satıcı aynı anda işlem yapmış olabilir)
      const res = await prisma.shopifyOrder.updateMany({
        where: { id: issue.id, stockIssueStatus: issue.stockIssueStatus },
        data: { stockIssueStatus: "restocked" },
      });
      restocked += res.count;
    } else if (decision === "manual") {
      const res = await prisma.shopifyOrder.updateMany({
        where: { id: issue.id, stockIssueStatus: issue.stockIssueStatus },
        data: { stockIssueStatus: "manual_required" },
      });
      if (res.count > 0) {
        manual += 1;
        await notifyStockManualRequired(issue.userId, issue.name).catch(() => {});
      }
    } else if (decision === "refund") {
      const result = await refundStockIssueOrder(issue.id, "auto_refunded");
      // "processing": iptal Shopify'da sürüyor — reconcileStuckRefunds teyit eder
      if (result.ok && result.outcome !== "already_handled") refunded += 1;
      else if (result.ok) handledOutside += 1; // satıcı Shopify'da kargolamış/iade etmiş
      else {
        failed += 1;
        log(`Otomatik iade başarısız (${issue.name}): ${result.error}`);
      }
    }
  }
  log(
    `Stok sorunları: ${issues.length} açık | ${restocked} stok döndü | ${refunded} iade | ` +
      `${handledOutside} Shopify'da zaten işlenmiş | ${manual} elle karar | ${failed} hata`
  );
}

async function archiveLongPausedListings(log: Log): Promise<void> {
  const cutoff = new Date(Date.now() - ARCHIVE_PAUSED_AFTER_DAYS * 24 * 60 * 60 * 1000);
  const listings = await prisma.shopifyListing.findMany({
    where: { status: "paused", pausedSince: { lte: cutoff }, shopifyProductId: { not: null } },
    select: {
      id: true,
      shopifyProductId: true,
      shopifyAccount: { select: { shopDomain: true, accessTokenEncrypted: true, uninstalledAt: true } },
    },
    take: ARCHIVE_BATCH,
  });

  let archived = 0;
  for (const l of listings) {
    const acc = l.shopifyAccount;
    try {
      if (acc.accessTokenEncrypted && !acc.uninstalledAt && l.shopifyProductId) {
        await setShopifyProductStatus(acc.shopDomain, decryptToken(acc.accessTokenEncrypted), l.shopifyProductId, "ARCHIVED");
      }
      // Uygulama kaldırılmışsa Shopify'a dokunulamaz ama kayıt yine sonlanır
      await prisma.shopifyListing.update({ where: { id: l.id }, data: { status: "ended", lastError: null } });
      archived += 1;
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      await prisma.shopifyListing.update({ where: { id: l.id }, data: { lastError: errMsg } }).catch(() => {});
      log(`Arşivleme hatası (${l.id}): ${errMsg}`);
    }
  }
  if (listings.length > 0) log(`Uzun stoksuz: ${archived}/${listings.length} ürün arşivlendi`);
}

async function processShopifyStockIssues(job: Job<ShopifyStockIssuesJobData>): Promise<void> {
  const log: Log = (msg) => void job.log(msg);
  await processOpenIssues(log);
  await reconcileStuckRefunds(log);
  await archiveLongPausedListings(log);
}

export function createShopifyStockIssuesWorker(connection: ConnectionOptions): Worker {
  const worker = new Worker<ShopifyStockIssuesJobData>("shopify-stock-issues", processShopifyStockIssues, {
    connection,
    concurrency: 1,
  });

  worker.on("completed", (job) => console.log(`[shopify-stock-issues] ✓ ${job.id}`));
  worker.on("failed", (job, err) => console.error(`[shopify-stock-issues] ✗ ${job?.id} | ${err.message}`));
  worker.on("error", (err) => console.error("[shopify-stock-issues] worker hatası:", err));

  return worker;
}
