// eBay mağazası bağlanınca OTOMATİK kurulum: pazarın (ABD/UK/AU/DE) standart
// Lean Automation politikaları + depo konumu. Satıcının kendi politikalarına
// bakılmaz; bizim adımızla olan varsa yeniden kullanılır, yoksa oluşturulur.
//
// İdempotent: tekrar çağrılması güvenli (isimle bulur, kopya açmaz). Eşzamanlı
// iki çağrıda oluşturma "isim zaten var" hatası verirse listeden yeniden bulur.
// Token ASLA loglanmaz.

import { prisma } from "@/lib/prisma";
import { EbayClient } from "@/lib/ebay/client";
import { getValidToken } from "@/lib/ebay/oauth";
import { fetchShippingServices } from "@/lib/ebay/trading";
import {
  POLICY_NAMES,
  buildFulfillmentPolicy,
  TR_LOCATION_KEY,
  buildLocation,
  buildPaymentPolicy,
  buildReturnPolicy,
  buildTrLocation,
  buildTrLocationWithPostal,
  leanLocationKey,
  pickShippingService,
  policyProfileFor,
  type MarketPolicyProfile,
} from "@/lib/ebay/policy-defaults";

const ACCOUNT_API = "/sell/account/v1";
const POLICY_PROGRAM = "SELLING_POLICY_MANAGEMENT";

export interface SellerSetup {
  fulfillmentPolicyId: string;
  /** Prime (2 gün) kargo politikası — kurulamazsa null (ilanlar standarta düşer). */
  fulfillmentPolicyIdFast: string | null;
  paymentPolicyId: string;
  returnPolicyId: string;
  /** ABD depo konumu (LEAN-EBAY_US) — yalnız ABD çıkışı açıkken offer'larda kullanılır. */
  merchantLocationKey: string;
  /** Türkiye depo konumu (LEAN-TR) — kurulamazsa null (TR çıkışlı yayın o zaman hata verir). */
  merchantLocationKeyTr: string | null;
}

type PolicyKind = "fulfillment" | "fulfillmentFast" | "payment" | "return";

const KIND_META: Record<PolicyKind, { path: string; listKey: string; idKey: string }> = {
  fulfillment: { path: "fulfillment_policy", listKey: "fulfillmentPolicies", idKey: "fulfillmentPolicyId" },
  // Hızlı politika da aynı eBay kaynağı; yalnız adı (POLICY_NAMES.fulfillmentFast) farklı
  fulfillmentFast: { path: "fulfillment_policy", listKey: "fulfillmentPolicies", idKey: "fulfillmentPolicyId" },
  payment: { path: "payment_policy", listKey: "paymentPolicies", idKey: "paymentPolicyId" },
  return: { path: "return_policy", listKey: "returnPolicies", idKey: "returnPolicyId" },
};

/** Satıcı "işletme politikaları" programında değilse dahil eder. */
async function ensurePolicyProgram(client: EbayClient): Promise<void> {
  const res = await client.get<{ programs?: { programType?: string }[] }>(
    `${ACCOUNT_API}/program/get_opted_in_programs`
  );
  if (res.programs?.some((p) => p.programType === POLICY_PROGRAM)) return;
  await client.post(`${ACCOUNT_API}/program/opt_in`, { programType: POLICY_PROGRAM });
}

async function findPolicyByName(
  client: EbayClient,
  kind: PolicyKind,
  marketplaceId: string
): Promise<string | null> {
  const meta = KIND_META[kind];
  const res = await client.get<Record<string, Record<string, string>[] | undefined>>(
    `${ACCOUNT_API}/${meta.path}`,
    { marketplace_id: marketplaceId }
  );
  const hit = (res[meta.listKey] ?? []).find((p) => p.name === POLICY_NAMES[kind]);
  return hit?.[meta.idKey] ?? null;
}

/** Bizim adımızla politika varsa ID'sini, yoksa oluşturup ID'sini döndürür. */
async function findOrCreatePolicy(
  client: EbayClient,
  kind: PolicyKind,
  marketplaceId: string,
  buildBody: () => Promise<unknown>
): Promise<string> {
  const existing = await findPolicyByName(client, kind, marketplaceId);
  if (existing) return existing;
  const meta = KIND_META[kind];
  try {
    const created = await client.post<Record<string, string>>(`${ACCOUNT_API}/${meta.path}`, await buildBody());
    const id = created?.[meta.idKey];
    if (id) return id;
  } catch (err) {
    // Eşzamanlı kurulum aynı ismi önce oluşturmuş olabilir → yeniden bak
    const raced = await findPolicyByName(client, kind, marketplaceId);
    if (raced) return raced;
    throw err;
  }
  throw new Error(`eBay ${kind} politikası oluşturuldu ama ID dönmedi`);
}

async function shippingServiceFor(profile: MarketPolicyProfile, token: string): Promise<string> {
  try {
    return pickShippingService(profile, await fetchShippingServices(profile.marketplaceId, token));
  } catch (err) {
    console.warn(
      `[ebay/policy-setup] kargo servis listesi alınamadı (${profile.marketplaceId}), varsayılan kullanılıyor:`,
      err instanceof Error ? err.message : err
    );
    return pickShippingService(profile, []);
  }
}

type LocationList = { locations?: { merchantLocationKey?: string }[] };

async function locationExists(client: EbayClient, key: string): Promise<boolean> {
  const res = await client.get<LocationList>("/sell/inventory/v1/location", { limit: "100" });
  return Boolean(res.locations?.some((l) => l.merchantLocationKey === key));
}

/**
 * Anahtarla depo konumu yoksa sırayla verilen gövdelerle oluşturmayı dener (idempotent:
 * önce listeden bakar; eşzamanlı oluşturma hatasında yeniden listeler).
 */
async function ensureLocationByKey(client: EbayClient, key: string, bodies: unknown[]): Promise<string> {
  if (await locationExists(client, key)) return key;
  let lastErr: unknown;
  for (const body of bodies) {
    try {
      await client.post(`/sell/inventory/v1/location/${encodeURIComponent(key)}`, body);
      return key;
    } catch (err) {
      lastErr = err;
      if (await locationExists(client, key)) return key;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("eBay depo konumu oluşturulamadı");
}

/** Bizim ABD depo konumumuz yoksa oluşturur. */
function ensureLocation(client: EbayClient, profile: MarketPolicyProfile): Promise<string> {
  return ensureLocationByKey(client, leanLocationKey(profile.marketplaceId), [buildLocation(profile)]);
}

/** Türkiye depo konumu (LEAN-TR). Kurulamazsa bağlantıyı BOZMAZ: null döner + loglanır. */
async function ensureTrLocation(client: EbayClient, marketplaceId: string): Promise<string | null> {
  try {
    return await ensureLocationByKey(client, TR_LOCATION_KEY, [buildTrLocation(), buildTrLocationWithPostal()]);
  } catch (err) {
    console.warn(
      `[ebay/policy-setup] TR depo konumu kurulamadı (${marketplaceId}):`,
      err instanceof Error ? err.message : err
    );
    return null;
  }
}

/**
 * Hesabın pazarına göre standart politikaları + depo konumunu kurar, ID'leri
 * EbayAccount'a yazar ve döndürür.
 */
export async function ensureSellerSetup(ebayAccountId: string): Promise<SellerSetup> {
  const account = await prisma.ebayAccount.findUnique({
    where: { id: ebayAccountId },
    select: { marketplace: true },
  });
  if (!account) throw new Error(`EbayAccount bulunamadı: ${ebayAccountId}`);

  const profile = policyProfileFor(account.marketplace);
  const token = await getValidToken(ebayAccountId);
  const client = new EbayClient(token, undefined, () => getValidToken(ebayAccountId));

  await ensurePolicyProgram(client);

  const mp = profile.marketplaceId;
  // Kargo servis listesi tek sefer çekilir (standart + hızlı politika aynı servisi kullanır)
  let serviceCode: Promise<string> | null = null;
  const sharedService = () => (serviceCode ??= shippingServiceFor(profile, token));

  const [paymentPolicyId, returnPolicyId, fulfillmentPolicyId, merchantLocationKey, merchantLocationKeyTr, fulfillmentPolicyIdFast] =
    await Promise.all([
      findOrCreatePolicy(client, "payment", mp, async () => buildPaymentPolicy(profile)),
      findOrCreatePolicy(client, "return", mp, async () => buildReturnPolicy(profile)),
      findOrCreatePolicy(client, "fulfillment", mp, async () =>
        buildFulfillmentPolicy(profile, await sharedService(), "standard")
      ),
      ensureLocation(client, profile),
      ensureTrLocation(client, mp),
      // Hızlı politika kurulamazsa bağlantıyı/yayını BOZMA — ilanlar standart politikayla gider
      findOrCreatePolicy(client, "fulfillmentFast", mp, async () =>
        buildFulfillmentPolicy(profile, await sharedService(), "fast")
      ).catch((err: unknown) => {
        console.warn(
          `[ebay/policy-setup] hızlı kargo politikası kurulamadı (${mp}):`,
          err instanceof Error ? err.message : err
        );
        return null;
      }),
    ]);

  const setup: SellerSetup = {
    fulfillmentPolicyId,
    fulfillmentPolicyIdFast,
    paymentPolicyId,
    returnPolicyId,
    merchantLocationKey,
    merchantLocationKeyTr,
  };
  await prisma.ebayAccount.update({
    where: { id: ebayAccountId },
    // Hızlı politika bu seferlik kurulamadıysa eski (varsa) ID'yi null'la EZME
    data: {
      ...setup,
      fulfillmentPolicyIdFast: fulfillmentPolicyIdFast ?? undefined,
      // TR konum bu seferlik kurulamadıysa eski (varsa) anahtarı null'la EZME
      merchantLocationKeyTr: merchantLocationKeyTr ?? undefined,
      policiesCheckedAt: new Date(),
    },
  });
  return setup;
}
