// VARYASYONLU eBay İLANI (renk / beden / stil) — Inventory Item Group.
//
// Amazon'da her renk/beden ayrı ASIN'dir; bizde de her biri ayrı Listing (ayrı SKU,
// ayrı fiyat/stok takibi). Kullanıcı birkaç Listing'i gruplayınca eBay'de TEK ilan
// altında seçenekli yayınlanır:
//   inventory_item (her SKU, varyant değeriyle) → inventory_item_group → offer (her SKU)
//   → publish_by_inventory_item_group → tek eBay listingId
// Fiyat/stok güncellemeleri SKU bazlı olduğu için mevcut repricer aynen çalışır.
// Siparişler SKU ile eşlenir (poll-orders önce SKU'ya bakar).
//
// Varyant değerleri: önce Amazon teknik tablosundan (Color/Size/Style…), olmazsa AI ile
// başlıklardan çıkarılır. Her üyenin değer kombinasyonu benzersiz olmak ZORUNDA.

import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { EbayClient } from "@/lib/ebay/client";
import { getValidToken } from "@/lib/ebay/oauth";
import { getPolicyIds } from "@/lib/ebay/account";
import { pickFulfillmentPolicyId } from "@/lib/ebay/policy-defaults";
import { suggestCategoryIdFor } from "@/lib/ebay/taxonomy";
import { identifierFields, loadCompetitorHints, type CompetitorHints } from "@/lib/ebay/competitor-hints";
import { resolveEbayMarketplace } from "@/lib/ebay-markets";
import { extractJson } from "@/lib/shopify/product-copy";
import { generateText, isTextAiConfigured } from "@/lib/ai/text-llm";
import { RetryLaterError, prepareListingContent, type PreparedContent } from "@/lib/ebay/listing-content";

export const MIN_MEMBERS = 2;
export const MAX_MEMBERS = 30;
const MAX_GROUP_IMAGES = 12;
const AI_MODEL = "claude-haiku-4-5";

// Amazon tablo anahtarı → eBay varyasyon özelliği (kanonik ad)
const SPEC_TO_ASPECT: Record<string, string> = {
  color: "Color",
  colour: "Color",
  farbe: "Color",
  size: "Size",
  "größe": "Size",
  style: "Style",
  pattern: "Pattern",
  capacity: "Capacity",
  scent: "Scent",
  flavor: "Flavor",
  flavour: "Flavor",
  material: "Material",
};
const ASPECT_ORDER = ["Color", "Size", "Style", "Pattern", "Capacity", "Scent", "Flavor", "Material"];

export interface VariantMember {
  listingId: string;
  title: string;
  specs: Record<string, string>;
}

export interface VariantPlan {
  variesBy: string[];
  values: Record<string, Record<string, string>>; // listingId → {Color: "Black"}
}

export class GroupBusyError extends RetryLaterError {
  constructor() {
    super("Varyasyonlu ilan şu an yayınlanıyor — birazdan tekrar denenecek");
    this.name = "GroupBusyError";
  }
}

/** Plan geçerli mi? Her üyenin tüm varyant değerleri dolu + kombinasyonlar benzersiz (saf). */
export function isValidPlan(plan: VariantPlan, memberIds: string[]): boolean {
  if (plan.variesBy.length === 0 || plan.variesBy.length > 2) return false;
  const seen = new Set<string>();
  for (const id of memberIds) {
    const v = plan.values[id];
    if (!v) return false;
    const combo = plan.variesBy.map((a) => (v[a] ?? "").trim().toLowerCase());
    if (combo.some((c) => !c)) return false;
    const key = combo.join("|");
    if (seen.has(key)) return false;
    seen.add(key);
  }
  return true;
}

/** Amazon teknik tablolarından varyant planı çıkarır; çıkmazsa null (saf). */
export function inferVariantsFromSpecs(members: VariantMember[]): VariantPlan | null {
  const perMember = members.map((m) => {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(m.specs)) {
      const aspect = SPEC_TO_ASPECT[k.trim().toLowerCase()];
      if (aspect && v && !out[aspect]) out[aspect] = v.trim().slice(0, 65);
    }
    return out;
  });
  const differing = ASPECT_ORDER.filter((a) => {
    const vals = perMember.map((p) => p[a]?.toLowerCase());
    return vals.every(Boolean) && new Set(vals).size > 1;
  });
  const ids = members.map((m) => m.listingId);
  for (const variesBy of [differing.slice(0, 1), differing.slice(0, 2)]) {
    if (!variesBy.length) continue;
    const values: VariantPlan["values"] = {};
    members.forEach((m, i) => {
      values[m.listingId] = Object.fromEntries(variesBy.map((a) => [a, perMember[i][a]]));
    });
    const plan = { variesBy, values };
    if (isValidPlan(plan, ids)) return plan;
  }
  return null;
}

const AiPlanSchema = z.object({
  variesBy: z.array(z.string().min(2).max(30)).min(1).max(2),
  values: z.array(z.record(z.string())),
});

/** Tablo yetmezse başlıklardan AI ile çıkarır (ağ). */
/** Grupta daha önce açılmış bir offer varsa onun konumunu okur (okunamazsa null → güncel karar kullanılır). */
async function existingGroupLocationKey(
  client: EbayClient,
  members: { ebayOfferId: string | null }[]
): Promise<string | null> {
  const existing = members.find((m) => m.ebayOfferId)?.ebayOfferId;
  if (!existing) return null;
  try {
    const offer = await client.get<{ merchantLocationKey?: string }>(
      `/sell/inventory/v1/offer/${encodeURIComponent(existing)}`
    );
    return offer.merchantLocationKey ?? null;
  } catch (err) {
    console.warn("[ebay/variations] mevcut offer konumu okunamadı:", err instanceof Error ? err.message : err);
    return null;
  }
}

export async function inferVariantsWithAi(members: VariantMember[]): Promise<VariantPlan | null> {
  if (!isTextAiConfigured()) return null;
  const prompt = [
    "These products are variations (e.g. color/size) of the same item. Find the 1 or 2",
    "attributes that differ between them and each product's value. Use eBay aspect names",
    "like Color, Size, Style, Pattern, Capacity. Values must be short (max 30 chars).",
    "",
    ...members.map((m, i) => `${i + 1}. ${m.title}`),
    "",
    'Return ONLY JSON: {"variesBy":["Color"],"values":[{"Color":"Black"},{"Color":"White"}]}',
    "values must have exactly one object per product, in the same order.",
  ].join("\n");
  try {
    // düşünme token'ları da bu sınıra sayılır; düşükse JSON yarıda kesilir
    const text = await generateText({ prompt, maxTokens: 4000, anthropicModel: AI_MODEL });
    const raw = AiPlanSchema.parse(JSON.parse(extractJson(text)));
    if (raw.values.length !== members.length) return null;
    const values: VariantPlan["values"] = {};
    members.forEach((m, i) => {
      values[m.listingId] = Object.fromEntries(
        raw.variesBy.map((a) => [a, String(raw.values[i][a] ?? "").trim().slice(0, 65)])
      );
    });
    const plan = { variesBy: raw.variesBy, values };
    return isValidPlan(plan, members.map((m) => m.listingId)) ? plan : null;
  } catch {
    return null;
  }
}

/** Grup başlığı: ilk üyenin başlığından varyant değerleri çıkarılır (saf). */
export function groupTitleFrom(title: string, plan: VariantPlan, firstId: string): string {
  let t = title;
  for (const v of Object.values(plan.values[firstId] ?? {})) {
    t = t.replace(new RegExp(`\\b${v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "gi"), " ");
  }
  return t.replace(/\s*[,|/-]\s*(?=[,|/-]|$)/g, "").replace(/\s{2,}/g, " ").trim().slice(0, 80);
}

/** inventory_item_group gövdesi (saf). */
export function buildGroupPayload(args: {
  title: string;
  description: string;
  imageUrls: string[];
  commonAspects: Record<string, string[]>;
  variesBy: string[];
  values: Record<string, string>[];
  skus: string[];
}): Record<string, unknown> {
  const specifications = args.variesBy.map((name) => ({
    name,
    values: [...new Set(args.values.map((v) => v[name]).filter(Boolean))],
  }));
  const common = Object.fromEntries(
    Object.entries(args.commonAspects).filter(([k]) => !args.variesBy.some((a) => a.toLowerCase() === k.toLowerCase()))
  );
  return {
    title: args.title,
    description: args.description,
    imageUrls: args.imageUrls.slice(0, MAX_GROUP_IMAGES),
    aspects: common,
    variantSKUs: args.skus,
    variesBy: {
      ...(args.variesBy.includes("Color") ? { aspectsImageVariesBy: ["Color"] } : {}),
      specifications,
    },
  };
}

function skuOf(listing: { ebaySku: string | null; product: { asin: string } }): string {
  return listing.ebaySku ?? `EBAY-${listing.product.asin}`;
}

/**
 * Grubu eBay'de tek varyasyonlu ilan olarak yayınlar. İdempotent: yayınlanmışsa
 * mevcut ilan ID'sini döner. Görseller hazırlanıyorsa / grup meşgulse RetryLaterError.
 */
export async function publishVariationGroup(groupId: string): Promise<{ listingId: string }> {
  const group = await prisma.ebayVariationGroup.findUnique({ where: { id: groupId } });
  if (!group) throw new Error(`Varyasyon grubu bulunamadı: ${groupId}`);
  if (group.status === "published" && group.ebayListingId) return { listingId: group.ebayListingId };

  const claimed = await prisma.ebayVariationGroup.updateMany({
    where: { id: groupId, status: { in: ["draft", "failed"] } },
    data: { status: "publishing", lastError: null },
  });
  if (claimed.count === 0) throw new GroupBusyError();

  try {
    const listingId = await runGroupPublish(groupId);
    await prisma.ebayVariationGroup.update({
      where: { id: groupId },
      data: { status: "published", ebayListingId: listingId, lastError: null },
    });
    return { listingId };
  } catch (err) {
    const retry = err instanceof RetryLaterError;
    await prisma.ebayVariationGroup.update({
      where: { id: groupId },
      data: {
        status: retry ? "draft" : "failed",
        lastError: (err instanceof Error ? err.message : String(err)).slice(0, 500),
      },
    });
    throw err;
  }
}

async function runGroupPublish(groupId: string): Promise<string> {
  const group = await prisma.ebayVariationGroup.findUniqueOrThrow({
    where: { id: groupId },
    include: {
      ebayAccount: { select: { id: true, marketplace: true } },
      listings: { where: { status: { not: "ended" } }, include: { product: true }, orderBy: { createdAt: "asc" } },
    },
  });
  const members = group.listings;
  if (members.length < MIN_MEMBERS) throw new Error("Varyasyon için en az 2 aktif ürün gerekli");

  const accountId = group.ebayAccountId;
  const marketplace = resolveEbayMarketplace(group.ebayAccount.marketplace);
  const token = await getValidToken(accountId);
  const client = new EbayClient(token, undefined, () => getValidToken(accountId), marketplace.locale);
  const policies = await getPolicyIds(accountId);

  // Rakip eBay ipuçları: tüm üyeler için TEK toplu sorgu (N+1 yok)
  // (depo ülke bazlı: her üyenin ASIN'i KENDİ pazarının satırından okunur; Product.asin tekil → anahtar çakışmaz)
  const hintsByAsin = new Map<string, CompetitorHints>();
  for (const market of new Set(members.map((m) => m.product.amazonMarket))) {
    const part = await loadCompetitorHints(members.filter((m) => m.product.amazonMarket === market).map((m) => m.product.asin), market);
    for (const [asin, h] of part) hintsByAsin.set(asin, h);
  }
  const categoryId = await suggestCategoryIdFor(
    members[0].product.title ?? group.title,
    hintsByAsin.get(members[0].product.asin)?.title ?? null,
    marketplace.key
  );
  if (!categoryId) throw new Error(`Grup başlığından ${marketplace.name} kategorisi bulunamadı`);

  // Her üyenin içeriği (AI metin + görseller + VeRO). Görsel bekleyen varsa RetryLaterError.
  const contents: PreparedContent[] = [];
  for (const m of members) {
    contents.push(
      await prepareListingContent({
        productId: m.productId,
        marketplace: marketplace.key,
        categoryId,
        accessToken: token,
        competitor: hintsByAsin.get(m.product.asin) ?? null,
      })
    );
  }

  const variant = (m: (typeof members)[number]) => (m.variantAspects ?? {}) as Record<string, string>;
  // Başlık AI metninden (Amazon başlığı eBay'e gitmez); ilk üyenin varyant değerleri çıkarılır
  const first = members[0];
  const title =
    groupTitleFrom(contents[0].title, { variesBy: group.variesBy, values: { [first.id]: variant(first) } }, first.id) ||
    contents[0].title;

  // Tek ilan olarak yayındaki üyeleri geri çek (varyasyonlu ilana taşınacak)
  for (const m of members) {
    if (m.ebayOfferId && m.ebayListingId && m.ebayListingId !== group.ebayListingId) {
      await client
        .post(`/sell/inventory/v1/offer/${encodeURIComponent(m.ebayOfferId)}/withdraw`, {})
        .catch((err: unknown) => console.warn(`[variations] withdraw ${m.id}:`, err instanceof Error ? err.message : err));
    }
  }

  // 1) Her SKU için inventory_item (varyant değerleri aspect olarak)
  for (let i = 0; i < members.length; i++) {
    const m = members[i];
    const c = contents[i];
    const aspects: Record<string, string[]> = { ...c.aspects };
    for (const [k, v] of Object.entries(variant(m))) aspects[k] = [v];
    await client.put(`/sell/inventory/v1/inventory_item/${encodeURIComponent(skuOf(m))}`, {
      availability: { shipToLocationAvailability: { quantity: m.currentQty } },
      condition: "NEW",
      product: { title, description: c.description, imageUrls: c.imageUrls, aspects, ...identifierFields(c) },
    });
  }

  // 2) Grup
  await client.put(`/sell/inventory/v1/inventory_item_group/${encodeURIComponent(group.groupKey)}`, buildGroupPayload({
    title,
    description: contents[0].description,
    imageUrls: contents.flatMap((c) => c.imageUrls),
    commonAspects: contents[0].aspects,
    variesBy: group.variesBy,
    values: members.map(variant),
    skus: members.map(skuOf),
  }));

  // Konum: grup daha önce yayınlandıysa mevcut konumu KORU (ilanlar kendiliğinden taşınmaz,
  // grup içinde TR/US karışmaz); yoksa mağazanın şu anki TR/US kararı.
  const locationKey = await existingGroupLocationKey(client, members) ?? policies.offerLocationKey;

  // 3) Her SKU için offer (varsa güncelle)
  for (const m of members) {
    if (m.currentPrice === null) throw new Error(`Fiyat hesaplanmamış: ${m.product.asin}`);
    const body = {
      sku: skuOf(m),
      marketplaceId: marketplace.key,
      format: "FIXED_PRICE",
      availableQuantity: m.currentQty,
      categoryId,
      listingPolicies: {
        // Üyenin Prime durumuna göre hızlı/standart kargo politikası
        fulfillmentPolicyId: pickFulfillmentPolicyId(m.product, policies),
        paymentPolicyId: policies.paymentPolicyId,
        returnPolicyId: policies.returnPolicyId,
      },
      merchantLocationKey: locationKey,
      pricingSummary: { price: { value: m.currentPrice.toFixed(2), currency: marketplace.currency } },
    };
    let offerId = m.ebayOfferId;
    if (offerId) {
      await client.put(`/sell/inventory/v1/offer/${encodeURIComponent(offerId)}`, body);
    } else {
      const created = await client.post<{ offerId?: string }>(`/sell/inventory/v1/offer`, body);
      offerId = created.offerId ?? null;
      if (!offerId) throw new Error(`Offer ID alınamadı — SKU: ${skuOf(m)}`);
    }
    await prisma.listing.update({
      where: { id: m.id },
      data: { ebaySku: skuOf(m), ebayOfferId: offerId, publishStage: "offer_created" },
    });
  }

  // 4) Yayınla
  const res = await client.post<{ listingId?: string }>(`/sell/inventory/v1/offer/publish_by_inventory_item_group`, {
    inventoryItemGroupKey: group.groupKey,
    marketplaceId: marketplace.key,
  });
  if (!res.listingId) throw new Error("Varyasyonlu ilan yayınlandı ama ilan ID dönmedi");

  await prisma.listing.updateMany({
    where: { id: { in: members.map((m) => m.id) } },
    data: { ebayListingId: res.listingId, publishStage: "published", status: "active", lastEbayError: null },
  });
  return res.listingId;
}

/** Listing'lerden plan çıkarır: önce Amazon tablosu, sonra AI. */
export async function planVariants(members: VariantMember[]): Promise<VariantPlan | null> {
  return inferVariantsFromSpecs(members) ?? (await inferVariantsWithAi(members));
}
