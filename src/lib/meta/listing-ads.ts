// Shopify ürünü duraklayınca/geri gelince o ürünün Meta reklamlarını eşler.
// Stoksuz (vitrinden kaldırılmış) ürüne reklam dönerse müşterinin parası boşa
// yanar. Bir kampanyanın hatası diğerlerini ve listing senkronunu DURDURMAZ —
// hata kampanyanın lastError'una yazılır, bir sonraki stok değişiminde yeniden denenir.
import { prisma } from "@/lib/prisma";
import { decryptToken } from "@/lib/crypto";
import { setCampaignStatus } from "@/lib/meta/campaigns";
import {
  META_AUTO_PAUSE_REASON,
  campaignsToPause,
  campaignsToResume,
} from "@/lib/shopify/stock-issues";

type Log = (msg: string) => void;

async function loadCampaigns(listingId: string) {
  return prisma.metaCampaign.findMany({
    where: { listingId },
    select: {
      id: true,
      status: true,
      autoPausedReason: true,
      metaCampaignId: true,
      metaAccount: { select: { accessTokenEncrypted: true } },
    },
  });
}

async function applyStatus(
  campaign: Awaited<ReturnType<typeof loadCampaigns>>[number],
  status: "ACTIVE" | "PAUSED",
  log: Log
): Promise<boolean> {
  try {
    const token = decryptToken(campaign.metaAccount.accessTokenEncrypted);
    await setCampaignStatus(campaign.metaCampaignId, token, status);
    await prisma.metaCampaign.update({
      where: { id: campaign.id },
      data: {
        status,
        autoPausedReason: status === "PAUSED" ? META_AUTO_PAUSE_REASON : null,
        lastError: null,
      },
    });
    return true;
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    log(`Meta kampanyası ${status} yapılamadı (${campaign.id}): ${errMsg}`);
    await prisma.metaCampaign
      .update({ where: { id: campaign.id }, data: { lastError: errMsg } })
      .catch(() => {});
    return false;
  }
}

/** Ürün duraklatıldı → harcayan kampanyaları durdur (işaretleyerek). */
export async function pauseAdsForListing(listingId: string, log: Log): Promise<number> {
  const targets = campaignsToPause(await loadCampaigns(listingId));
  let done = 0;
  for (const c of targets) if (await applyStatus(c, "PAUSED", log)) done += 1;
  if (targets.length > 0) log(`Meta: ${done}/${targets.length} kampanya stok nedeniyle durduruldu`);
  return done;
}

/** Ürün geri geldi → yalnız sistemin durdurduğu kampanyaları yeniden aç. */
export async function resumeAdsForListing(listingId: string, log: Log): Promise<number> {
  const targets = campaignsToResume(await loadCampaigns(listingId));
  let done = 0;
  for (const c of targets) if (await applyStatus(c, "ACTIVE", log)) done += 1;
  if (targets.length > 0) log(`Meta: ${done}/${targets.length} kampanya stok dönünce yeniden açıldı`);
  return done;
}
