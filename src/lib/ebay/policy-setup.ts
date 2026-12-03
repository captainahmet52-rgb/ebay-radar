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
  buildLocation,
  buildPaymentPolicy,
  buildReturnPolicy,
  leanLocationKey,
  pickShippingService,
  policyProfileFor,
  type MarketPolicyProfile,
} from "@/lib/ebay/policy-defaults";

const ACCOUNT_API = "/sell/account/v1";
const POLICY_PROGRAM = "SELLING_POLICY_MANAGEMENT";

export interface SellerSetup {
  fulfillmentPolicyId: string;
  paymentPolicyId: string;
  returnPolicyId: string;
  merchantLocationKey: string;
}

type PolicyKind = "fulfillment" | "payment" | "return";

const KIND_META: Record<PolicyKind, { path: string; listKey: string; idKey: string }> = {
  fulfillment: { path: "fulfillment_policy", listKey: "fulfillmentPolicies", idKey: "fulfillmentPolicyId" },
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

/** Bizim depo konumumuz yoksa oluşturur. */
async function ensureLocation(client: EbayClient, profile: MarketPolicyProfile): Promise<string> {
  const key = leanLocationKey(profile.marketplaceId);
  const res = await client.get<{ locations?: { merchantLocationKey?: string }[] }>(
    "/sell/inventory/v1/location",
    { limit: "100" }
  );
  if (res.locations?.some((l) => l.merchantLocationKey === key)) return key;
  try {
    await client.post(`/sell/inventory/v1/location/${encodeURIComponent(key)}`, buildLocation(profile));
  } catch (err) {
    const again = await client.get<{ locations?: { merchantLocationKey?: string }[] }>(
      "/sell/inventory/v1/location",
      { limit: "100" }
    );
    if (!again.locations?.some((l) => l.merchantLocationKey === key)) throw err;
  }
  return key;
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
  const [paymentPolicyId, returnPolicyId, fulfillmentPolicyId, merchantLocationKey] = await Promise.all([
    findOrCreatePolicy(client, "payment", mp, async () => buildPaymentPolicy(profile)),
    findOrCreatePolicy(client, "return", mp, async () => buildReturnPolicy(profile)),
    findOrCreatePolicy(client, "fulfillment", mp, async () =>
      buildFulfillmentPolicy(profile, await shippingServiceFor(profile, token))
    ),
    ensureLocation(client, profile),
  ]);

  const setup = { fulfillmentPolicyId, paymentPolicyId, returnPolicyId, merchantLocationKey };
  await prisma.ebayAccount.update({
    where: { id: ebayAccountId },
    data: { ...setup, policiesCheckedAt: new Date() },
  });
  return setup;
}
