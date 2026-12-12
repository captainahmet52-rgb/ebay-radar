// eBay hesap politikaları — ilan yayınlarken gereken politika ID'leri + depo konumu.
//
// Kaynak: policy-setup.ts mağazanın PAZARINA göre (ABD/UK/AU/DE) bizim standart
// politikalarımızı kurar. Burada DB'deki kayıt geçerliyse (bizim depo anahtarımız
// + üç politika dolu) API'ye gidilmez; değilse kurulum (idempotent) yeniden çalışır.
// Böylece bağlanırken kurulum yarıda kaldıysa ilk ilanda kendiliğinden tamamlanır.

import { prisma } from "@/lib/prisma";
import { ensureSellerSetup, type SellerSetup } from "@/lib/ebay/policy-setup";
import { leanLocationKey } from "@/lib/ebay/policy-defaults";

/** DB kaydı bu pazar için bizim kurulumumuzla tam mı? (saf) */
export function isSetupComplete(account: {
  marketplace: string;
  fulfillmentPolicyId: string | null;
  paymentPolicyId: string | null;
  returnPolicyId: string | null;
  merchantLocationKey: string | null;
}): boolean {
  return Boolean(
    account.fulfillmentPolicyId &&
      account.paymentPolicyId &&
      account.returnPolicyId &&
      // Eski sürüm politikaları hep ABD'den okuyordu — bizim pazar anahtarımız
      // değilse kayıt güvenilmez, yeniden kurulur.
      account.merchantLocationKey === leanLocationKey(account.marketplace)
  );
}

/** Hızlı politika eksikse yeniden denemeden önce beklenecek süre (ms) — her yayında API'ye gitme. */
const FAST_BACKFILL_RETRY_MS = 24 * 3600 * 1000;

/**
 * Kurulum tam ama Prime (hızlı) politikası yok mu — ve son kontrolün üstünden yeterli
 * süre geçti mi? (saf) Eski bağlanmış mağazalar ilk yayında bir kez tamamlanır;
 * kurulamıyorsa günde bir denenir (her yayında değil).
 */
export function needsFastPolicyBackfill(
  account: { fulfillmentPolicyIdFast: string | null; policiesCheckedAt: Date | null },
  now: Date = new Date()
): boolean {
  if (account.fulfillmentPolicyIdFast) return false;
  if (!account.policiesCheckedAt) return true;
  return now.getTime() - account.policiesCheckedAt.getTime() > FAST_BACKFILL_RETRY_MS;
}

/** İlan için politika ID'leri + depo anahtarı; eksikse otomatik kurar. */
export async function getPolicyIds(ebayAccountId: string): Promise<SellerSetup> {
  const account = await prisma.ebayAccount.findUnique({
    where: { id: ebayAccountId },
    select: {
      marketplace: true,
      fulfillmentPolicyId: true,
      fulfillmentPolicyIdFast: true,
      policiesCheckedAt: true,
      paymentPolicyId: true,
      returnPolicyId: true,
      merchantLocationKey: true,
    },
  });
  if (!account) throw new Error(`EbayAccount bulunamadı: ${ebayAccountId}`);

  if (isSetupComplete(account)) {
    const current: SellerSetup = {
      fulfillmentPolicyId: account.fulfillmentPolicyId as string,
      fulfillmentPolicyIdFast: account.fulfillmentPolicyIdFast,
      paymentPolicyId: account.paymentPolicyId as string,
      returnPolicyId: account.returnPolicyId as string,
      merchantLocationKey: account.merchantLocationKey as string,
    };
    if (!needsFastPolicyBackfill(account)) return current;
    // Standart kurulum tam: hızlı politika tamamlanamazsa yayını BOZMA, mevcut ID'lerle devam
    try {
      return await ensureSellerSetup(ebayAccountId);
    } catch (err) {
      console.warn(
        "[ebay/account] hızlı politika tamamlanamadı, standartla devam:",
        err instanceof Error ? err.message : err
      );
      return current;
    }
  }
  return ensureSellerSetup(ebayAccountId);
}

/** Politikalar hazır mı? Değilse kurmayı dener; olmazsa sebebi döner. */
export async function checkPoliciesValid(ebayAccountId: string): Promise<{
  valid: boolean;
  missing: string[];
}> {
  try {
    await getPolicyIds(ebayAccountId);
    return { valid: true, missing: [] };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    return { valid: false, missing: [`otomatik kurulum başarısız: ${reason.slice(0, 300)}`] };
  }
}
