// Ürünü takibe alan ya da sepete koyan alıcıya kendiliğinden indirim teklifi (eBay Negotiation API).
//
// Zarar koruması: teklif sabit TUTAR olarak gönderilir ve eBay komisyonu + reklam payı düşüldükten sonra
// en az offerProfitFloor() kadar kâr bırakır. Amazon fiyatı bayatsa ya da stok kesin değilse teklif gitmez.
// Aynı alıcıya ikinci teklifi eBay engeller: find_eligible_items yalnız teklif gönderilebilecek ilanları döner.
import { prisma } from "@/lib/prisma";
import { storeName } from "@/lib/store-name";
import { runBatched } from "@/lib/batch";
import { EbayClient } from "@/lib/ebay/client";
import { getValidToken } from "@/lib/ebay/oauth";
import { resolveEbayMarketplace } from "@/lib/ebay-markets";
import { AD_FEE_SELECT, resolveExtraCosts, withAdFee } from "@/lib/cross-market";
import { computeSaleProfit, convertSourceToEbayCurrency } from "@/lib/repricer";

const NEGOTIATION = "/sell/negotiation/v1";
const PAGE = 200;
const CONCURRENCY = 3;
const MAX_DISCOUNT_PCT = 10;
/** eBay %5'ten küçük teklifi kabul etmez. */
const MIN_DISCOUNT_PCT = 5;
const OFFER_DAYS = 2;
/** Amazon satış vergisi kâr hesabında yok, fiyat da teklif sürerken artabilir: maliyetin bu kadarı pay bırakılır. */
const COST_BUFFER_RATE = 0.1;
const MIN_PROFIT = 0.5;
const MAX_PRICE_AGE_MS = 12 * 60 * 60 * 1000;
export const AUTO_OFFER_EVENT = "auto_offer";

/** Tekliften sonra kalması gereken en az kâr (eBay para birimi). */
export function offerProfitFloor(cost: number, userMinProfit: number): number {
  return Math.max(userMinProfit, cost * COST_BUFFER_RATE + MIN_PROFIT);
}

export interface OfferInput {
  price: number;
  /** Amazon maliyeti, eBay para biriminde (sabit ek maliyet dahil). */
  cost: number;
  commission: number;
  ebaySite: string;
  /** Uluslararası ücret + kur + reklam payı. */
  extraRate: number;
  userMinProfit: number;
}

/** Kâr tabanını koruyan en büyük indirim (%10'dan %5'e); hiçbiri korumuyorsa null. */
export function bestOffer(i: OfferInput): { price: number; pct: number; profit: number } | null {
  if (!(i.price > 0) || !(i.cost > 0)) return null;
  const floor = offerProfitFloor(i.cost, i.userMinProfit);
  for (let pct = MAX_DISCOUNT_PCT; pct >= MIN_DISCOUNT_PCT; pct--) {
    const price = Math.floor(i.price * (100 - pct) + 1e-6) / 100;
    const { netProfit } = computeSaleProfit(price, i.cost, i.commission, i.ebaySite, i.extraRate);
    if (netProfit >= floor) return { price, pct, profit: netProfit };
  }
  return null;
}

export interface AutoOfferResult {
  eligible: number;
  sent: number;
  /** Zarar koruması yüzünden teklif gönderilmeyen ilan. */
  skipped: number;
  failed: number;
}

/** Tek mağaza. Bir ilandaki hata diğerlerini durdurmaz; sayılır ve loglanır. */
export async function sendAutoOffers(ebayAccountId: string, now: Date = new Date()): Promise<AutoOfferResult> {
  const out: AutoOfferResult = { eligible: 0, sent: 0, skipped: 0, failed: 0 };
  const account = await prisma.ebayAccount.findUnique({
    where: { id: ebayAccountId },
    select: { id: true, marketplace: true, isActive: true, needsReauth: true, autoOfferEnabled: true, ...AD_FEE_SELECT },
  });
  if (!account?.autoOfferEnabled || !account.isActive || account.needsReauth) return out;

  const client = new EbayClient(
    await getValidToken(ebayAccountId), undefined, () => getValidToken(ebayAccountId), "en-US", account.marketplace
  );
  const ids: string[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const page = await client.get<{ eligibleItems?: { listingId: string }[] } | undefined>(
      `${NEGOTIATION}/find_eligible_items`, { limit: String(PAGE), offset: String(offset) }
    );
    const items = page?.eligibleItems ?? [];
    ids.push(...items.map((x) => x.listingId));
    if (items.length < PAGE) break;
  }
  out.eligible = ids.length;

  for (let i = 0; i < ids.length; i += PAGE) {
    const listings = await prisma.listing.findMany({
      where: {
        ebayAccountId,
        ebayListingId: { in: ids.slice(i, i + PAGE) },
        status: "active",
        currentQty: { gt: 0 },
        currentPrice: { gt: 0 },
        // Eski ve varyasyonlu ilanda maliyetin hangi seçeneğe ait olduğu kesin değil
        isLegacy: false,
        variationGroupId: null,
        product: { amazonStockStatus: "in_stock", amazonPrice: { gt: 0 }, lastScrapedAt: { gte: new Date(now.getTime() - MAX_PRICE_AGE_MS) } },
      },
      include: { product: true, user: true },
    });
    out.skipped += ids.slice(i, i + PAGE).length - listings.length;

    await runBatched(listings, CONCURRENCY, async (l) => {
      try {
        const { product, user } = l;
        const extras = withAdFee(resolveExtraCosts(user, product.amazonMarket, l.ebaySite), account);
        const cost = await convertSourceToEbayCurrency(product.amazonPrice! + extras.extraSourceFixed, product.amazonMarket, l.ebaySite);
        const offer = bestOffer({
          price: l.currentPrice!, cost, commission: product.ebayFeeRate, ebaySite: l.ebaySite,
          extraRate: extras.extraRate, userMinProfit: user.uploadMinProfitAmount,
        });
        if (!offer) { out.skipped++; return; }

        const currency = resolveEbayMarketplace(l.ebaySite).currency;
        const res = await client.post<{ offers?: unknown[] }>(`${NEGOTIATION}/send_offer_to_interested_buyers`, {
          allowCounterOffer: false,
          offerDuration: { unit: "DAY", value: OFFER_DAYS },
          offeredItems: [{ listingId: l.ebayListingId, quantity: 1, price: { currency, value: offer.price.toFixed(2) } }],
        });
        out.sent++;
        await prisma.listingEvent.create({
          data: {
            userId: l.userId, ebayAccountId, listingId: l.id, productId: l.productId, type: AUTO_OFFER_EVENT,
            oldValue: l.currentPrice, newValue: offer.price,
            detail: `${res?.offers?.length ?? 0} alıcıya %${offer.pct} indirimli teklif (kalan kâr ${offer.profit.toFixed(2)} ${currency})`,
          },
        });
      } catch (err) {
        out.failed++;
        console.error(`[auto-offers] ${l.ebayListingId}:`, err instanceof Error ? err.message.slice(0, 300) : err);
      }
    });
  }
  return out;
}

/** Otomatik teklifi AÇIK tüm mağazalar. Bir mağazanın hatası diğerlerini durdurmaz. */
export async function sendAllAutoOffers(): Promise<string[]> {
  const accounts = await prisma.ebayAccount.findMany({
    where: { autoOfferEnabled: true, isActive: true, needsReauth: false },
    select: { id: true, ebayUserId: true, ebayUsername: true },
    orderBy: { id: "asc" },
  });
  return runBatched(accounts, CONCURRENCY, async (a) => {
    try {
      const r = await sendAutoOffers(a.id);
      return `${storeName(a)}: uygun ${r.eligible}, gönderildi ${r.sent}, zarar koruması ${r.skipped}, hata ${r.failed}`;
    } catch (err) {
      const msg = err instanceof Error ? err.message.slice(0, 300) : "hata";
      console.error(`[auto-offers] ${storeName(a)}:`, msg);
      return `${storeName(a)}: HATA ${msg}`;
    }
  });
}
