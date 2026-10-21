// Stok sorunu olan Shopify siparişini iptal + iade eder (satıcının "iade et"
// tıklaması ve 48 saatlik otomatik iade AYNI yoldan geçer).
import { prisma } from "@/lib/prisma";
import { decryptToken } from "@/lib/crypto";
import { cancelOrderForInventory, fetchLiveOrderState } from "@/lib/shopify/orders";
import { isOrderAlreadyHandled } from "@/lib/shopify/stock-issues";
import { notifyStockRefundFailed } from "@/lib/admin-notify";

export type StockRefundResult =
  | { ok: true; outcome: "refunded" | "already_handled" | "processing" }
  | { ok: false; error: string };

// orderCancel Shopify'da arka plan işi olarak yürür — sonucu bu kadar bekleriz;
// bitmezse sipariş "refunding"de kalır ve reconcileStuckRefunds sonradan teyit eder.
const CONFIRM_ATTEMPTS = 5;
const CONFIRM_INTERVAL_MS = 2_000;
/** Bu süreden uzun "refunding"de kalan sipariş yarıda kalmış sayılır. */
const STUCK_REFUND_AFTER_MS = 15 * 60 * 1000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function loadOrderWithAccount(orderId: string) {
  return prisma.shopifyOrder.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      userId: true,
      name: true,
      shopifyOrderId: true,
      shopifyAccount: { select: { shopDomain: true, accessTokenEncrypted: true, uninstalledAt: true } },
    },
  });
}

function accountToken(account: { accessTokenEncrypted: string | null; uninstalledAt: Date | null }): string {
  if (!account.accessTokenEncrypted || account.uninstalledAt) {
    throw new Error("Mağaza bağlantısı yok (uygulama kaldırılmış)");
  }
  return decryptToken(account.accessTokenEncrypted);
}

async function markFailed(order: { id: string; userId: string; name: string }, errMsg: string): Promise<void> {
  await prisma.shopifyOrder.update({
    where: { id: order.id },
    data: { stockIssueStatus: "refund_failed", stockIssueError: errMsg.slice(0, 500) },
  });
  await notifyStockRefundFailed(order.userId, order.name, errMsg).catch(() => {});
}

/**
 * Siparişi Shopify'da iptal eder, ödemeyi iade eder; sonucu siparişe yazar.
 * Başarısızlıkta durum `refund_failed` olur ve admin'e kritik bildirim düşer —
 * otomatik iade bir daha denenmez (iptal geri alınamaz, körlemesine tekrar riskli).
 */
export async function refundStockIssueOrder(
  orderId: string,
  finalStatus: "refunded" | "auto_refunded"
): Promise<StockRefundResult> {
  // Atomik durum kapısı: satıcının tıklaması ile otomatik iade aynı anda gelirse
  // yalnız biri ilerler (iptal geri alınamaz). Otomatik iade yalnız süresi GERÇEKTEN
  // dolmuş sorunu alır — satıcı bu arada süreyi uzattıysa dokunmaz; refund_failed'ı
  // da körlemesine tekrar denemez (yalnız satıcı elle tekrar deneyebilir).
  const now = new Date();
  const claimed = await prisma.shopifyOrder.updateMany({
    where:
      finalStatus === "refunded"
        ? { id: orderId, stockIssueStatus: { in: ["open", "contacted", "refund_failed", "manual_required"] } }
        : {
            id: orderId,
            stockIssueStatus: { in: ["open", "contacted"] },
            OR: [{ stockIssueDeadline: null }, { stockIssueDeadline: { lte: now } }],
          },
    data: { stockIssueStatus: "refunding" },
  });
  if (claimed.count === 0) return { ok: false, error: "İade zaten işleniyor ya da sorun kapandı" };

  const order = await loadOrderWithAccount(orderId);
  if (!order) return { ok: false, error: "Sipariş bulunamadı" };

  try {
    const token = accountToken(order.shopifyAccount);
    const shop = order.shopifyAccount.shopDomain;

    // Geri alınamaz işlemden önce canlı durum: satıcı bu arada kargolamış/iade
    // etmişse (bizim senkron bunu görmeyebilir) siparişe DOKUNMA, sorunu kapat.
    const live = await fetchLiveOrderState(shop, token, order.shopifyOrderId);
    if (!live || isOrderAlreadyHandled(live)) {
      await prisma.shopifyOrder.update({
        where: { id: order.id },
        data: {
          stockIssueStatus: "resolved",
          stockIssueError: live ? null : "Sipariş Shopify'da bulunamadı",
          ...(live ? { financialStatus: live.financialStatus, fulfillmentStatus: live.fulfillmentStatus } : {}),
        },
      });
      return { ok: true, outcome: "already_handled" };
    }

    await cancelOrderForInventory(shop, token, order.shopifyOrderId);

    // İptal arka planda tamamlanır — "iade yapıldı" demeden önce teyit et
    for (let i = 0; i < CONFIRM_ATTEMPTS; i++) {
      await sleep(CONFIRM_INTERVAL_MS);
      const after = await fetchLiveOrderState(shop, token, order.shopifyOrderId);
      if (after?.cancelled) {
        await prisma.shopifyOrder.update({
          where: { id: order.id },
          data: {
            stockIssueStatus: finalStatus,
            stockIssueError: null,
            financialStatus: after.financialStatus,
          },
        });
        return { ok: true, outcome: "refunded" };
      }
    }
    // Henüz bitmedi: "refunding"de kalır, reconcileStuckRefunds teyit eder
    return { ok: true, outcome: "processing" };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    // Bu yazım da patlarsa sipariş "refunding"de kalır → reconcileStuckRefunds toplar
    await markFailed(order, errMsg).catch(() => {});
    return { ok: false, error: errMsg };
  }
}

/**
 * Yarıda kalmış iadeleri toplar (worker yeniden başladı, iptal işi geç bitti, DB
 * yazımı patladı…). Shopify'daki canlı duruma bakar: iptal olmuşsa "refunded",
 * olmamışsa "refund_failed" + admin bildirimi (satıcı panelden tekrar deneyebilir).
 */
export async function reconcileStuckRefunds(log: (msg: string) => void): Promise<void> {
  const stuck = await prisma.shopifyOrder.findMany({
    where: { stockIssueStatus: "refunding", updatedAt: { lt: new Date(Date.now() - STUCK_REFUND_AFTER_MS) } },
    select: { id: true },
    take: 50,
  });

  for (const { id } of stuck) {
    const order = await loadOrderWithAccount(id);
    if (!order) continue;
    try {
      const token = accountToken(order.shopifyAccount);
      const live = await fetchLiveOrderState(order.shopifyAccount.shopDomain, token, order.shopifyOrderId);
      if (live?.cancelled) {
        await prisma.shopifyOrder.update({
          where: { id },
          data: { stockIssueStatus: "refunded", stockIssueError: null, financialStatus: live.financialStatus },
        });
        log(`Yarıda kalan iade teyit edildi: ${order.name}`);
      } else {
        await markFailed(order, "İade işlemi tamamlanmadı (Shopify'da sipariş iptal görünmüyor)");
        log(`Yarıda kalan iade başarısız sayıldı: ${order.name}`);
      }
    } catch (err) {
      await markFailed(order, err instanceof Error ? err.message : String(err)).catch(() => {});
    }
  }
}
