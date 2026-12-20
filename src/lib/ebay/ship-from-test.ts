// "Amerika çıkışlı listelemeyi dene" — GEÇİCİ test ilanı ile eBay'in ABD konumuna izin verip
// vermediğini ölçer. Sonuç EbayAccount.canListFromUs'a yazılır.
//
// Güvenlik: Listing satırı OLUŞTURULMAZ (kota/sayaçlara girmez); SKU LEAN-USTEST-<hesap>-<ts>.
// Başarılı yayın da olsa offer HEMEN geri çekilir, offer + inventory item silinir (finally).
// Kargo/iade/ödeme politikaları değişmez — mağazanın standart politikaları kullanılır.
//
// Saf parçalar (sınıflandırma, bekleme süresi): ship-from.ts

import { prisma } from "@/lib/prisma";
import { EbayClient } from "@/lib/ebay/client";
import { getValidToken } from "@/lib/ebay/oauth";
import { loadSellerSetup } from "@/lib/ebay/account";
import { pickFulfillmentPolicyId } from "@/lib/ebay/policy-defaults";
import { getRequiredAspects, suggestCategoryId } from "@/lib/ebay/taxonomy";
import { buildAspects } from "@/lib/ebay/inventory";
import { resolveEbayMarketplace } from "@/lib/ebay-markets";
import {
  US_TEST_OK,
  classifyPublishError,
  usTestCooldown,
  usTestIncompleteText,
  usTestRejectedText,
} from "@/lib/ebay/ship-from";

export type UsTestStatus = "open" | "closed" | "incomplete" | "cooldown";

export interface UsTestOutcome {
  status: UsTestStatus;
  /** Kullanıcıya gösterilen Türkçe özet */
  message: string;
  canListFromUs: boolean | null;
  testedAt: string | null;
  /** cooldown: kaç ms sonra tekrar denenebilir */
  retryAfterMs?: number;
}

const TEST_PRICE_FACTOR = 3; // ~1 sn'lik yayında kimse almasın diye normalin üstünde fiyat
const TEST_PRICE_MIN = 19.99;
const MAX_TITLE = 80;
const MAX_IMAGES = 3;

interface TestProduct {
  id: string;
  title: string | null;
  asin: string;
  amazonPrice: number | null;
  calculatedEbayPrice: number | null;
  isPrime: boolean | null;
  ebayImageUrls: string[];
}

interface TestContent {
  categoryId: string;
  title: string;
  description: string;
  aspects: Record<string, string[]>;
}

const PRODUCT_WHERE = {
  status: "active",
  amazonStockStatus: "in_stock",
  ebayImageStatus: "ready",
  amazonPrice: { not: null },
  ebayImageUrls: { isEmpty: false },
} as const;

const PRODUCT_SELECT = {
  id: true,
  title: true,
  asin: true,
  amazonPrice: true,
  calculatedEbayPrice: true,
  isPrime: true,
  ebayImageUrls: true,
} as const;

/** En ucuz uygun depo ürünü: önce AI metni hazır olan (AI maliyeti yok), yoksa asgari içerikle. */
async function pickTestProduct(
  marketplaceKey: string
): Promise<{ product: TestProduct; cached: TestContent | null } | null> {
  const withCopy = await prisma.ebayListingContent.findFirst({
    where: { marketplace: marketplaceKey, product: PRODUCT_WHERE },
    orderBy: { product: { amazonPrice: "asc" } },
    include: { product: { select: PRODUCT_SELECT } },
  });
  if (withCopy) {
    return {
      product: withCopy.product,
      cached: {
        categoryId: withCopy.categoryId,
        title: withCopy.title,
        description: withCopy.description,
        aspects: (withCopy.aspects ?? {}) as Record<string, string[]>,
      },
    };
  }
  const plain = await prisma.product.findFirst({
    where: PRODUCT_WHERE,
    orderBy: { amazonPrice: "asc" },
    select: PRODUCT_SELECT,
  });
  return plain ? { product: plain, cached: null } : null;
}

async function minimalContent(product: TestProduct, marketplaceKey: string): Promise<TestContent | null> {
  const title = (product.title ?? `Item ${product.asin}`).slice(0, MAX_TITLE);
  const categoryId = await suggestCategoryId(title, marketplaceKey);
  if (!categoryId) return null;
  const required = await getRequiredAspects(categoryId, marketplaceKey).catch(() => [] as string[]);
  return {
    categoryId,
    title,
    description: `<p>${title.replace(/[<>&]/g, "")}</p>`,
    aspects: buildAspects(required, product),
  };
}

function testPrice(p: TestProduct): number {
  const base = p.calculatedEbayPrice ?? (p.amazonPrice ?? 0) * 1.3;
  return Math.round(Math.max(base * TEST_PRICE_FACTOR, TEST_PRICE_MIN) * 100) / 100;
}

/** Temizlik adımı: hata yutulmaz ama sonraki adımları da durdurmaz. */
async function tryStep(label: string, fn: () => Promise<unknown>): Promise<boolean> {
  try {
    await fn();
    return true;
  } catch (err) {
    console.warn(`[ebay/ship-from-test] temizlik: ${label} başarısız:`, err instanceof Error ? err.message : err);
    return false;
  }
}

/** Test ilanını kapatır + siler. Dönüş: yayındaki ilan kapatılamadıysa false (uyarı gerekir). */
async function cleanup(client: EbayClient, sku: string, offerId: string | null, published: boolean): Promise<boolean> {
  let closed = true;
  if (offerId) {
    const enc = encodeURIComponent(offerId);
    if (published) {
      closed =
        (await tryStep("withdraw", () => client.post(`/sell/inventory/v1/offer/${enc}/withdraw`, {}))) ||
        (await tryStep("withdraw (2. deneme)", () => client.post(`/sell/inventory/v1/offer/${enc}/withdraw`, {})));
    }
    await tryStep("offer sil", () => client.delete(`/sell/inventory/v1/offer/${enc}`));
  }
  await tryStep("inventory_item sil", () => client.delete(`/sell/inventory/v1/inventory_item/${encodeURIComponent(sku)}`));
  return closed;
}

async function saveResult(
  accountId: string,
  data: { canListFromUs?: boolean; usTestResult: string }
): Promise<UsTestOutcome["testedAt"]> {
  const row = await prisma.ebayAccount.update({
    where: { id: accountId },
    data,
    select: { usTestAt: true },
  });
  return row.usTestAt?.toISOString() ?? null;
}

/**
 * Testi çalıştırır. usTestAt önce ATOMİK olarak "alınır" (çift tıklama / eşzamanlı istek güvenliği);
 * eBay'e hiç dokunulmadan önce vazgeçilirse eski değere geri konur.
 */
export async function runUsListingTest(accountId: string, now: Date = new Date()): Promise<UsTestOutcome> {
  const account = await prisma.ebayAccount.findUnique({
    where: { id: accountId },
    select: { marketplace: true, usTestAt: true, canListFromUs: true, usTestResult: true },
  });
  if (!account) throw new Error(`EbayAccount bulunamadı: ${accountId}`);

  const cd = usTestCooldown(account.usTestAt, now);
  if (!cd.allowed) {
    return {
      status: "cooldown",
      message: "Bu mağaza için test günde 1 kez yapılabilir.",
      canListFromUs: account.canListFromUs,
      testedAt: account.usTestAt?.toISOString() ?? null,
      retryAfterMs: cd.retryAfterMs,
    };
  }
  const cutoff = new Date(now.getTime() - (24 * 3600 * 1000));
  const claim = await prisma.ebayAccount.updateMany({
    where: { id: accountId, OR: [{ usTestAt: null }, { usTestAt: { lt: cutoff } }] },
    data: { usTestAt: now },
  });
  if (claim.count === 0) {
    return { status: "cooldown", message: "Test zaten çalışıyor veya bugün yapıldı.", canListFromUs: account.canListFromUs, testedAt: null, retryAfterMs: 60_000 };
  }

  let touchedEbay = false;
  try {
    return await executeTest(accountId, account.marketplace, () => {
      touchedEbay = true;
    });
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    console.warn("[ebay/ship-from-test] beklenmeyen hata:", detail);
    const message = usTestIncompleteText(classifyPublishError(err).detail || detail);
    if (!touchedEbay) {
      // eBay'e yazmadan düştük → günlük hakkı yakma
      await prisma.ebayAccount.update({ where: { id: accountId }, data: { usTestAt: account.usTestAt, usTestResult: message } });
      return { status: "incomplete", message, canListFromUs: account.canListFromUs, testedAt: account.usTestAt?.toISOString() ?? null };
    }
    const testedAt = await saveResult(accountId, { usTestResult: message });
    return { status: "incomplete", message, canListFromUs: account.canListFromUs, testedAt };
  }
}

async function executeTest(accountId: string, marketplace: string, markTouched: () => void): Promise<UsTestOutcome> {
  const mp = resolveEbayMarketplace(marketplace);
  const incomplete = async (msg: string, touched: boolean): Promise<UsTestOutcome> => {
    const message = usTestIncompleteText(msg);
    const cur = await prisma.ebayAccount.findUnique({ where: { id: accountId }, select: { canListFromUs: true, usTestAt: true } });
    if (!touched) {
      throw new Error(msg);
    }
    const testedAt = await saveResult(accountId, { usTestResult: message });
    return { status: "incomplete", message, canListFromUs: cur?.canListFromUs ?? null, testedAt };
  };

  // Politikalar + ABD konumu (TR zorunlu değil; test ABD anahtarını kullanır)
  const { setup } = await loadSellerSetup(accountId, { requireTr: false });

  const picked = await pickTestProduct(mp.key);
  if (!picked) {
    return incomplete("Test için uygun depo ürünü yok (aktif, stokta, AI görseli hazır). Birkaç ürün yüklendikten sonra tekrar dene.", false);
  }
  const content = picked.cached ?? (await minimalContent(picked.product, mp.key));
  if (!content) return incomplete("Test ürünü için eBay kategorisi bulunamadı.", false);

  const token = await getValidToken(accountId);
  const client = new EbayClient(token, undefined, () => getValidToken(accountId), mp.locale);
  const sku = `LEAN-USTEST-${accountId}-${Date.now()}`.slice(0, 50);
  let offerId: string | null = null;
  let published = false;
  let publishError: unknown = null;

  markTouched();
  try {
    await client.put(`/sell/inventory/v1/inventory_item/${encodeURIComponent(sku)}`, {
      availability: { shipToLocationAvailability: { quantity: 1 } },
      condition: "NEW",
      product: {
        title: content.title,
        description: content.description,
        imageUrls: picked.product.ebayImageUrls.slice(0, MAX_IMAGES),
        ...(Object.keys(content.aspects).length > 0 ? { aspects: content.aspects } : {}),
      },
    });
    const created = await client.post<{ offerId?: string }>(`/sell/inventory/v1/offer`, {
      sku,
      marketplaceId: mp.key,
      format: "FIXED_PRICE",
      availableQuantity: 1,
      categoryId: content.categoryId,
      listingPolicies: {
        fulfillmentPolicyId: pickFulfillmentPolicyId(picked.product, setup),
        paymentPolicyId: setup.paymentPolicyId,
        returnPolicyId: setup.returnPolicyId,
      },
      // TEST: bilerek ABD konumu
      merchantLocationKey: setup.merchantLocationKey,
      pricingSummary: { price: { value: testPrice(picked.product).toFixed(2), currency: mp.currency } },
    });
    offerId = created.offerId ?? null;
    if (!offerId) throw new Error("Test offer ID alınamadı");
    try {
      await client.post(`/sell/inventory/v1/offer/${encodeURIComponent(offerId)}/publish`, {});
      published = true;
    } catch (err) {
      publishError = err;
    }
  } catch (err) {
    // inventory_item / offer aşaması: konum kısıtı değil, başka sorun
    await cleanup(client, sku, offerId, false);
    return incomplete(classifyPublishError(err).detail || "bilinmeyen hata", true);
  }

  const closed = await cleanup(client, sku, offerId, published);

  if (published) {
    const message = closed
      ? US_TEST_OK
      : `${US_TEST_OK} — UYARI: test ilanı otomatik kapatılamadı (SKU ${sku}); eBay hesabından elle bitir`;
    const testedAt = await saveResult(accountId, { canListFromUs: true, usTestResult: message });
    return { status: "open", message, canListFromUs: true, testedAt };
  }

  const cls = classifyPublishError(publishError);
  if (cls.kind === "location_rejected") {
    const message = usTestRejectedText(cls.errorId);
    const testedAt = await saveResult(accountId, { canListFromUs: false, usTestResult: message });
    return { status: "closed", message, canListFromUs: false, testedAt };
  }
  return incomplete(`${cls.errorId !== undefined ? `eBay ${cls.errorId}: ` : ""}${cls.detail || "yayın reddedildi"}`, true);
}
