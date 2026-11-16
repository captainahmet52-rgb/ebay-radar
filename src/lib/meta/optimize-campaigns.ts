// Meta kampanyalarını tek tek değerlendirir (src/lib/meta/optimizer.ts kuralları),
// kararı kampanyaya yazar ve zarar koruması açıksa zarar eden kampanyayı durdurur.
// meta-poll-campaigns worker'ı harcama senkronundan SONRA çağırır.
//
// Her kampanya KENDİ harcaması + KENDİ açılışından sonra o ürünün aldığı siparişlerle
// değerlendirilir (aynı ürünün eski kampanyasının harcaması yeni kampanyayı öldürmesin).
// Siparişler ürün bazında sayılır (reklam bazında değil) → koruma "durdurmama" yönünde
// temkinlidir. Sipariş ya da harcama verisi taze değilse YALNIZ not yazılır, durdurulmaz.
import { prisma } from "@/lib/prisma";
import { decryptToken } from "@/lib/crypto";
import { setCampaignStatus } from "@/lib/meta/campaigns";
import { SHOPIFY_PRICING } from "@/lib/shopify/pricing";
import { runBatched, DB_CONCURRENCY } from "@/lib/batch";
import { LOSS_GUARD_REASON, breakevenCpa, evaluateCampaign, shouldAutoPause } from "@/lib/meta/optimizer";

type Log = (msg: string) => void;

// Sipariş senkronu (30 dk) ve harcama senkronu bundan eskiyse otomatik durdurma yapılmaz
const FRESH_MS = 2 * 60 * 60 * 1000;

function loadCampaigns() {
  return prisma.metaCampaign.findMany({
    where: { status: { in: ["ACTIVE", "PAUSED"] } },
    select: {
      id: true,
      listingId: true,
      status: true,
      spendUsd: true,
      clicks: true,
      createdAt: true,
      lastSyncAt: true,
      lastError: true,
      metaCampaignId: true,
      lossGuardSpendUsd: true,
      optVerdict: true,
      optNote: true,
      ordersAttributed: true,
      metaAccount: { select: { accessTokenEncrypted: true, autoStopLosers: true } },
      listing: {
        select: {
          userId: true,
          shopifyAccountId: true,
          salePrice: true,
          shopifyAccount: { select: { lastOrdersSyncAt: true } },
          product: { select: { aliCostUsd: true, aliShippingUsd: true } },
        },
      },
    },
  });
}

type Campaign = Awaited<ReturnType<typeof loadCampaigns>>[number];

function isFresh(at: Date | null, now: number): boolean {
  return at !== null && now - at.getTime() <= FRESH_MS;
}

async function optimizeOne(c: Campaign, now: number, log: Log): Promise<boolean> {
  const { listing } = c;
  if (listing.salePrice === null) return false;

  const orders = await prisma.shopifyOrder.count({
    where: {
      userId: listing.userId,
      shopifyAccountId: listing.shopifyAccountId,
      shopifyCreatedAt: { gte: c.createdAt },
      lineItems: { array_contains: [{ listingId: c.listingId }] },
      OR: [{ financialStatus: null }, { financialStatus: { notIn: ["REFUNDED", "VOIDED"] } }],
    },
  });
  const breakevenCpaUsd = breakevenCpa(
    listing.salePrice,
    listing.product.aliCostUsd + listing.product.aliShippingUsd,
    SHOPIFY_PRICING
  );
  const result = evaluateCampaign({ spendUsd: c.spendUsd, clicks: c.clicks, orders, breakevenCpaUsd });
  const dataFresh =
    isFresh(listing.shopifyAccount.lastOrdersSyncAt, now) && isFresh(c.lastSyncAt, now) && c.lastError === null;
  const pause = shouldAutoPause(result, c, {
    autoStopEnabled: c.metaAccount.autoStopLosers,
    dataFresh,
    breakevenCpaUsd,
  });

  let note = result.note;
  if (pause) {
    await setCampaignStatus(c.metaCampaignId, decryptToken(c.metaAccount.accessTokenEncrypted), "PAUSED");
    note = `Otomatik durduruldu: ${result.note}`;
    log(`Zarar koruması: kampanya ${c.id} durduruldu — ${result.note}`);
  } else if (result.shouldPause && c.status === "ACTIVE" && !dataFresh) {
    note = `${result.note} (sipariş verisi güncel değil — otomatik durdurma bekletiliyor)`;
  }

  const changed = pause || c.optVerdict !== result.verdict || c.optNote !== note || c.ordersAttributed !== orders;
  if (changed) {
    await prisma.metaCampaign.update({
      where: { id: c.id },
      data: {
        optVerdict: result.verdict,
        optNote: note,
        ordersAttributed: orders,
        ...(pause
          ? {
              status: "PAUSED",
              autoPausedReason: LOSS_GUARD_REASON,
              lossGuardPausedAt: new Date(now),
              lossGuardSpendUsd: c.spendUsd,
              lastError: null,
            }
          : {}),
      },
    });
  }
  return pause;
}

export async function optimizeCampaigns(log: Log): Promise<{ evaluated: number; paused: number }> {
  const campaigns = await loadCampaigns();
  const now = Date.now();
  const outcomes = await runBatched(campaigns, DB_CONCURRENCY, async (c) => {
    try {
      return await optimizeOne(c, now, log);
    } catch (err) {
      // Bir kampanyanın hatası diğerlerini durdurmaz; Meta durdu ama DB yazılamadıysa
      // sonraki turda (DB hâlâ ACTIVE) idempotent durdurma tekrarlanır
      const msg = err instanceof Error ? err.message : String(err);
      log(`Optimizasyon hatası (${c.id}): ${msg}`);
      await prisma.metaCampaign.update({ where: { id: c.id }, data: { lastError: msg } }).catch(() => {});
      return false;
    }
  });
  return { evaluated: campaigns.length, paused: outcomes.filter(Boolean).length };
}
