// Kullanıcının "yeniden kontrol et" düğmeleri: limit ve mağaza paketi. ok=false → hak geri verilir.
import { prisma } from "@/lib/prisma";
import { EbayClient } from "@/lib/ebay/client";
import { getValidToken } from "@/lib/ebay/oauth";
import { refreshAccountLimitsById, type SellingLimits } from "@/lib/ebay/selling-limits";
import { fetchStoreTier, storeTierData, STORE_TIER_LABEL_TR } from "@/lib/ebay/store-subscription";
import { formatPauseDate, isLimitPaused } from "@/lib/ebay/limit-pause";

export interface RecheckResult {
  ok: boolean;
  message: string;
}

const fmt = (n: number) => n.toLocaleString("tr-TR");

function limitText({ qty, amount, currency }: SellingLimits): string {
  const parts = [qty !== null ? `${fmt(qty)} ilan` : null, amount !== null ? `${fmt(amount)} ${currency ?? ""}`.trim() : null];
  return parts.filter(Boolean).join(" / ") || "sınır yok";
}

export async function recheckLimits(ebayAccountId: string): Promise<RecheckResult> {
  const r = await refreshAccountLimitsById(ebayAccountId);
  if (!r.limits) return { ok: false, message: "eBay limitin okunamadı. Eski bilgi duruyor, hakkın yanmadı." };
  if (r.resumed) return { ok: true, message: `Limitin yükseldi (${limitText(r.limits)}). Duran yükleme devam ediyor.` };
  const account = await prisma.ebayAccount.findUnique({ where: { id: ebayAccountId }, select: { limitPausedUntil: true } });
  const until = account?.limitPausedUntil;
  if (until && isLimitPaused(until)) {
    return { ok: true, message: `Limitin aynı (${limitText(r.limits)}). Yükleme ${formatPauseDate(until)} tarihinde devam eder.` };
  }
  return { ok: true, message: `eBay aylık limitin: ${limitText(r.limits)}.` };
}

export async function recheckStoreTier(ebayAccountId: string): Promise<RecheckResult> {
  const token = await getValidToken(ebayAccountId);
  const tier = await fetchStoreTier(new EbayClient(token, undefined, () => getValidToken(ebayAccountId)));
  if (!tier) return { ok: false, message: "Mağaza paketin okunamadı. Eski bilgi duruyor, hakkın yanmadı." };
  await prisma.ebayAccount.update({ where: { id: ebayAccountId }, data: storeTierData(tier) });
  return { ok: true, message: `Paketin: ${STORE_TIER_LABEL_TR[tier.tier]}. Aylık ücretsiz ilan hakkın: ${fmt(tier.freeListings)}.` };
}
