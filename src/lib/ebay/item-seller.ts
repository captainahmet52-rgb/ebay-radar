// İlan no → satıcı kullanıcı adı (Browse API). Adres yalnız sabit taban + rakamlardan kurulur.
import { getApplicationToken } from "@/lib/ebay/oauth";
import { cleanSellerId } from "@/lib/rival-stores";

/** Varyasyonlu ilan: get_item_by_legacy_id yerine item group ucu gerekir. */
const ITEM_GROUP_ERROR = 11006;

interface BrowseBody {
  seller?: { username?: string };
  items?: { seller?: { username?: string } }[];
  errors?: { errorId?: number }[];
}

/** Satıcı adı; ilan yoksa null. eBay hatası/zaman aşımı fırlatır. */
export async function findListingSeller(itemId: string): Promise<string | null> {
  if (!/^\d{9,15}$/.test(itemId)) return null;
  const token = await getApplicationToken();
  const base = process.env.EBAY_SANDBOX === "true" ? "https://api.sandbox.ebay.com" : "https://api.ebay.com";
  const get = async (path: string) => {
    const res = await fetch(`${base}/buy/browse/v1/item/${path}`, {
      headers: { Authorization: `Bearer ${token}`, "X-EBAY-C-MARKETPLACE-ID": "EBAY_US" },
      signal: AbortSignal.timeout(10_000),
    });
    return { status: res.status, body: (await res.json().catch(() => null)) as BrowseBody | null };
  };

  let r = await get(`get_item_by_legacy_id?legacy_item_id=${itemId}`);
  if (r.status === 400 && r.body?.errors?.some((e) => e.errorId === ITEM_GROUP_ERROR)) {
    r = await get(`get_items_by_item_group?item_group_id=${itemId}`);
  }
  if (r.status === 404) return null;
  const seller = r.status === 200 ? cleanSellerId(r.body?.seller?.username ?? r.body?.items?.[0]?.seller?.username) : null;
  if (!seller) throw new Error(`eBay ilan sorgusu başarısız: ${r.status}`);
  return seller;
}
