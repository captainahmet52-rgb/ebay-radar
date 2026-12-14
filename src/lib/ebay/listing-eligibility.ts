// Bir ilan fiyat/stok taramasında (poll-product) işlenebilir mi?
// İş kuralı: mağaza KAPALI (abonelik ödenmedi → isActive=false) ya da bağlantı KOPUK
// (needsReauth) ise o mağazanın ilanlarında HİÇBİR şey yapılmaz: yeni yayın yok, fiyat/stok
// güncellemesi yok, yeniden açma yok. Canlı eBay ilanlarına dokunulmaz (bitirilmez, stok sıfırlanmaz).
// Mağaza yeniden açılınca kaldığı yerden devam edilir.

export interface PollEligibilityListing {
  status: string;
  lastEbayError: string | null;
  ebayAccount: { isActive: boolean; needsReauth?: boolean } | null;
}

/** Mağaza işlem yapmaya uygun mu? (aktif abonelik + bağlantı kopuk değil) */
export function isStoreOperational(account: { isActive: boolean; needsReauth?: boolean } | null | undefined): boolean {
  return account?.isActive === true && account.needsReauth !== true;
}

/**
 * - Mağaza kapalı / bağlantısı kopuk → asla uygun değil.
 * - status "active" → uygun.
 * - status "paused" → yalnız eBay hatası yoksa (stok kaynaklı duraklatma) uygun.
 */
export function isListingEligibleForPoll(listing: PollEligibilityListing): boolean {
  if (!isStoreOperational(listing.ebayAccount)) return false;
  if (listing.status === "active") return true;
  return listing.status === "paused" && !listing.lastEbayError;
}

/**
 * Prisma `ebayAccount` filtresi (Listing.where içinde) — isStoreOperational ile AYNI kural.
 * Dispatch/guard sorgularında kapalı mağaza ilanları taranmaz ve DB'de duraklatılmaz.
 */
export const OPERATIONAL_STORE_WHERE = { isActive: true, needsReauth: false } as const;
