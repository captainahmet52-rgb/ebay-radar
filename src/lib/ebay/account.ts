// eBay hesap politikaları — ilan yayınlarken gereken politika ID'leri + depo konumu.
//
// Kaynak: policy-setup.ts mağazanın PAZARINA göre (ABD/UK/AU/DE) bizim standart
// politikalarımızı kurar. Burada DB'deki kayıt geçerliyse (bizim depo anahtarımız
// + üç politika dolu) API'ye gidilmez; değilse kurulum (idempotent) yeniden çalışır.
// Böylece bağlanırken kurulum yarıda kaldıysa ilk ilanda kendiliğinden tamamlanır.

import { prisma } from "@/lib/prisma";
import { EbayReauthRequiredError } from "@/lib/ebay/reauth";
import { ensureSellerSetup, type SellerSetup } from "@/lib/ebay/policy-setup";
import { leanLocationKey } from "@/lib/ebay/policy-defaults";
import { needsSetupBackfill, pickOfferLocationKey, resolveShipFrom, type ShipFrom } from "@/lib/ebay/ship-from";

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

/** getPolicyIds sonucu: kurulum + bu yayında offer'a yazılacak KONUM (TR/US kararı verilmiş). */
export interface ResolvedSetup extends SellerSetup {
  /** resolveShipFrom kararı: ilan hangi konumlu açılacak */
  shipFrom: ShipFrom;
  /** Offer'a yazılacak merchantLocationKey (shipFrom'a göre LEAN-TR veya LEAN-<pazar>) */
  offerLocationKey: string;
}

const TR_LOCATION_ERROR =
  "Türkiye çıkış konumu (LEAN-TR) eBay'de kurulamadı — ilan yayınlanmadı. Birazdan tekrar denenecek; " +
  "sürerse Mağazalar sayfasından konumu 'Amerika' seçip denemeyi düşün veya destekle iletişime geç.";
const OWN_LOCATION_ERROR = "Kendi adresin eBay'e kaydedilemedi, ilan yayınlanmadı. Adresini kontrol edip yeniden dene.";

/** Kurulum + konum kararı: TR seçiliyken TR anahtarı yoksa Amerika'ya SESSİZCE düşmek yerine hata verir. */
function resolveSetup(setup: SellerSetup, shipFrom: ShipFrom): ResolvedSetup {
  const offerLocationKey = pickOfferLocationKey(shipFrom, {
    us: setup.merchantLocationKey,
    tr: setup.merchantLocationKeyTr,
    own: setup.merchantLocationKeyOwn ?? null,
  });
  if (!offerLocationKey) throw new Error(shipFrom === "OWN" ? OWN_LOCATION_ERROR : TR_LOCATION_ERROR);
  return { ...setup, shipFrom, offerLocationKey };
}

/**
 * Kurulumu DB'den okur, eksikse tamamlar. `requireTr`: TR konumu bu çağrı için ZORUNLU mu
 * (TR çıkışı seçiliyken yayın yolu) — zorunluysa eksik TR konumu günlük bekleme olmadan
 * hemen kurulur, kurulamazsa Türkçe hata fırlatır (Amerika'ya sessizce düşmez).
 */
export async function loadSellerSetup(
  ebayAccountId: string,
  opts: { requireTr: boolean | "auto" } = { requireTr: "auto" }
): Promise<{ setup: SellerSetup; shipFrom: ShipFrom }> {
  const account = await prisma.ebayAccount.findUnique({
    where: { id: ebayAccountId },
    select: {
      marketplace: true,
      fulfillmentPolicyId: true,
      policiesCheckedAt: true,
      paymentPolicyId: true,
      returnPolicyId: true,
      merchantLocationKey: true,
      merchantLocationKeyTr: true,
      merchantLocationKeyOwn: true,
      shipFromMode: true,
      canListFromUs: true,
    },
  });
  if (!account) throw new Error(`EbayAccount bulunamadı: ${ebayAccountId}`);

  const shipFrom = resolveShipFrom(account);
  const requireTr = opts.requireTr === "auto" ? shipFrom === "TR" : opts.requireTr;

  if (isSetupComplete(account)) {
    const current: SellerSetup = {
      fulfillmentPolicyId: account.fulfillmentPolicyId as string,
      paymentPolicyId: account.paymentPolicyId as string,
      returnPolicyId: account.returnPolicyId as string,
      merchantLocationKey: account.merchantLocationKey as string,
      merchantLocationKeyTr: account.merchantLocationKeyTr,
      merchantLocationKeyOwn: account.merchantLocationKeyOwn,
    };
    const trRequiredButMissing = requireTr && !current.merchantLocationKeyTr;
    if (!trRequiredButMissing && !needsSetupBackfill(account)) return { setup: current, shipFrom };
    // Standart kurulum tam: eksik parça tamamlanamazsa yayını BOZMA (TR zorunluysa hata ver)
    try {
      const setup = await ensureSellerSetup(ebayAccountId);
      if (trRequiredButMissing && !setup.merchantLocationKeyTr) throw new Error(TR_LOCATION_ERROR);
      // Bu seferki kurulum TR'yi kuramadıysa DB'deki eski anahtarı koru
      return { setup: { ...setup, merchantLocationKeyTr: setup.merchantLocationKeyTr ?? current.merchantLocationKeyTr }, shipFrom };
    } catch (err) {
      if (trRequiredButMissing) {
        console.warn("[ebay/account] TR konumu tamamlanamadı:", err instanceof Error ? err.message : err);
        throw new Error(TR_LOCATION_ERROR);
      }
      console.warn(
        "[ebay/account] eksik kurulum parçası tamamlanamadı, mevcutla devam:",
        err instanceof Error ? err.message : err
      );
      return { setup: current, shipFrom };
    }
  }
  const setup = await ensureSellerSetup(ebayAccountId);
  if (requireTr && !setup.merchantLocationKeyTr) throw new Error(TR_LOCATION_ERROR);
  return { setup, shipFrom };
}

/** İlan için politika ID'leri + (TR/US kararı verilmiş) depo anahtarı; eksikse otomatik kurar. */
export async function getPolicyIds(ebayAccountId: string): Promise<ResolvedSetup> {
  const { setup, shipFrom } = await loadSellerSetup(ebayAccountId);
  return resolveSetup(setup, shipFrom);
}

/** Politikalar hazır mı? Değilse kurmayı dener; olmazsa sebebi döner. */
export async function checkPoliciesValid(ebayAccountId: string): Promise<{
  valid: boolean;
  missing: string[];
  /** true = sebep politika değil, mağaza bağlantısı kopmuş (yeniden bağlanmalı). */
  reauth?: boolean;
}> {
  try {
    await getPolicyIds(ebayAccountId);
    return { valid: true, missing: [] };
  } catch (err) {
    if (err instanceof EbayReauthRequiredError) return { valid: false, missing: [err.message], reauth: true };
    const reason = err instanceof Error ? err.message : String(err);
    return { valid: false, missing: [`otomatik kurulum başarısız: ${reason.slice(0, 300)}`] };
  }
}
