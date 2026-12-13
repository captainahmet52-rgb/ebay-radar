// Listing'i güvenli sil: eBay'de ÖNCE sonlandır (qty 0 + offer withdraw), eBay onayladıktan
// SONRA DB satırını sil. Aksi halde "sildim" denip eBay'de satılabilir kalır → OVERSELL.
// Kullanıcı DELETE route'u ve admin toplu sonlandırma aynı fonksiyonu kullanır.
import { prisma } from "@/lib/prisma";
import { endListing } from "@/lib/ebay/inventory";

export interface EndableListing {
  id: string;
  ebayListingId: string | null;
  ebaySku: string | null;
  ebayOfferId: string | null;
  ebayAccountId: string;
  product: { asin: string | null } | null;
}

export type EndAndDeleteResult =
  | { ok: true; endedOnEbay: boolean }
  | { ok: false; error: string };

/**
 * eBay'de yayındaysa önce sonlandırır; başarısızsa DB satırını SİLMEZ ve { ok:false } döner.
 * DB silme hatası (eBay tarafı güvenli olduktan sonra) fırlatılır — çağıran yakalar.
 */
export async function endAndDeleteListing(listing: EndableListing): Promise<EndAndDeleteResult> {
  let endedOnEbay = false;

  if (listing.ebayListingId) {
    const sku = listing.ebaySku ?? (listing.product?.asin ? `EBAY-${listing.product.asin}` : null);
    try {
      await endListing(listing.ebayAccountId, sku, listing.ebayOfferId ?? null);
      endedOnEbay = true;
    } catch (err) {
      console.error("[end-and-delete eBay end]", err instanceof Error ? err.message : "hata");
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false, error: msg.slice(0, 200) };
    }
  }

  // eBay güvenli (veya hiç yayında değildi) — şimdi DB satırını sil.
  await prisma.listing.delete({ where: { id: listing.id } });
  return { ok: true, endedOnEbay };
}
