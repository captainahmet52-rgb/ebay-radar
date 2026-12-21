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
  decideReturnPolicyUpdate,
  decideFulfillmentPolicyUpdate,
  RETURN_POLICY_VERSION,
  type ExistingReturnPolicy,
  type ExistingFulfillmentPolicy,
  type FulfillmentVariant,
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

type PolicyRecord = Record<string, unknown>;

/** Bizim adımızla politika kaydı (tüm alanlarıyla) — yoksa null. */
async function findPolicyRecord(
  client: EbayClient,
  kind: PolicyKind,
  marketplaceId: string
): Promise<PolicyRecord | null> {
  const meta = KIND_META[kind];
  const res = await client.get<Record<string, PolicyRecord[] | undefined>>(
    `${ACCOUNT_API}/${meta.path}`,
    { marketplace_id: marketplaceId }
  );
  return (res[meta.listKey] ?? []).find((p) => p.name === POLICY_NAMES[kind]) ?? null;
}

async function findPolicyByName(
  client: EbayClient,
  kind: PolicyKind,
  marketplaceId: string
): Promise<string | null> {
  const hit = await findPolicyRecord(client, kind, marketplaceId);
  const id = hit?.[KIND_META[kind].idKey];
  return typeof id === "string" ? id : null;
}

/**
 * Bizim adımızla politika varsa ID'sini, yoksa oluşturup ID'sini döndürür.
 * `onExisting`: bulunan MEVCUT kayıt için çağrılır (ör. iade politikasını güncel kurala getirme);
 * hata fırlatmamalıdır — fırlatırsa kurulumu bozmamak için yutulup loglanır.
 */
async function findOrCreatePolicy(
  client: EbayClient,
  kind: PolicyKind,
  marketplaceId: string,
  buildBody: () => Promise<unknown>,
  onExisting?: (record: PolicyRecord) => Promise<void>
): Promise<string> {
  const record = await findPolicyRecord(client, kind, marketplaceId);
  const existing = record?.[KIND_META[kind].idKey];
  if (record && typeof existing === "string") {
    if (onExisting) {
      await onExisting(record).catch((err: unknown) =>
        console.warn(`[ebay/policy-setup] ${kind} politikası güncellenemedi (${marketplaceId}):`, err instanceof Error ? err.message : err)
      );
    }
    return existing;
  }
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

export type ReturnPolicySyncResult = "ok" | "updated" | "failed";

/**
 * Mevcut Lean iade politikası alıcı-ödemeli / kısa süreliyse ücretsiz iadeye çevirir
 * (PUT /sell/account/v1/return_policy/{id}). İdempotent: uyuyorsa eBay'ye yazmaz.
 * ASLA fırlatmaz — hata loglanır, "failed" döner (kurulum/yayın bozulmaz). Token loglanmaz.
 */
export async function reconcileReturnPolicy(
  client: EbayClient,
  record: PolicyRecord,
  profile: MarketPolicyProfile
): Promise<ReturnPolicySyncResult> {
  const id = record[KIND_META.return.idKey];
  if (typeof id !== "string") return "failed";
  const decision = decideReturnPolicyUpdate(record as ExistingReturnPolicy, profile);
  if (!decision.update) return "ok";
  try {
    await client.put(`${ACCOUNT_API}/return_policy/${encodeURIComponent(id)}`, decision.body);
    console.log(`[ebay/policy-setup] iade politikası ücretsiz iadeye güncellendi (${profile.marketplaceId}): ${decision.reasons.join(", ")}`);
    return "updated";
  } catch (err) {
    console.warn(
      `[ebay/policy-setup] iade politikası güncellenemedi (${profile.marketplaceId}):`,
      err instanceof Error ? err.message.slice(0, 300) : err
    );
    return "failed";
  }
}

export async function reconcileFulfillmentPolicy(
  client: EbayClient,
  record: PolicyRecord,
  profile: MarketPolicyProfile,
  serviceCode: string,
  variant: FulfillmentVariant
): Promise<ReturnPolicySyncResult> {
  const id = record[KIND_META.fulfillment.idKey];
  if (typeof id !== "string") return "failed";
  const decision = decideFulfillmentPolicyUpdate(record as ExistingFulfillmentPolicy, profile, serviceCode, variant);
  if (!decision.update) return "ok";
  try {
    await client.put(`${ACCOUNT_API}/fulfillment_policy/${encodeURIComponent(id)}`, decision.body);
    console.log(`[ebay/policy-setup] ${variant === "fast" ? "hızlı kargo" : "standart kargo"} politikası güncellendi (${profile.marketplaceId}): ${decision.reasons.join(", ")}`);
    return "updated";
  } catch (err) {
    console.warn(`[ebay/policy-setup] kargo politikası güncellenemedi (${profile.marketplaceId}):`, err instanceof Error ? err.message.slice(0, 300) : err);
    return "failed";
  }
}

/**
 * Kurulumu TAM mağazalar için: Lean iade ve kargo politikalarını güncel kurala getirir ve başarılıysa
 * EbayAccount.returnPolicyVersion = RETURN_POLICY_VERSION yazar (günlük "limits" işi çağırır → bir kez).
 * Politika henüz yoksa ("missing") sürüm yazılmaz — kurulum yolu onu ücretsiz iadeyle oluşturur.
 * ASLA fırlatmaz.
 */
export async function syncReturnPolicy(ebayAccountId: string): Promise<ReturnPolicySyncResult | "missing"> {
  try {
    const account = await prisma.ebayAccount.findUnique({
      where: { id: ebayAccountId },
      select: { marketplace: true },
    });
    if (!account) return "failed";
    const profile = policyProfileFor(account.marketplace);
    const token = await getValidToken(ebayAccountId);
    const client = new EbayClient(token, undefined, () => getValidToken(ebayAccountId));
    const record = await findPolicyRecord(client, "return", profile.marketplaceId);
    const fulfillment = await findPolicyRecord(client, "fulfillment", profile.marketplaceId);
    const fulfillmentFast = await findPolicyRecord(client, "fulfillmentFast", profile.marketplaceId);
    if (!record || !fulfillment) return "missing";
    const serviceCode = await shippingServiceFor(profile, token);
    const results: ReturnPolicySyncResult[] = [
      await reconcileReturnPolicy(client, record, profile),
      await reconcileFulfillmentPolicy(client, fulfillment, profile, serviceCode, "standard"),
    ];
    if (fulfillmentFast) results.push(await reconcileFulfillmentPolicy(client, fulfillmentFast, profile, serviceCode, "fast"));
    const result: ReturnPolicySyncResult = results.includes("failed") ? "failed" : results.includes("updated") ? "updated" : "ok";
    if (result !== "failed") {
      await prisma.ebayAccount.update({ where: { id: ebayAccountId }, data: { returnPolicyVersion: RETURN_POLICY_VERSION } });
    }
    return result;
  } catch (err) {
    console.warn(`[ebay/policy-setup] iade politikası eşitlenemedi (${ebayAccountId}):`, err instanceof Error ? err.message.slice(0, 300) : err);
    return "failed";
  }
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
  // İade politikası güncel kurala (ücretsiz iade) doğrulandı mı? Yeni oluşturulan her zaman uyar;
  // mevcut olan reconcileReturnPolicy ile güncellenir. Doğrulanamazsa sürüm yazılmaz → günlük iş dener.
  let returnVerified = false;
  let fulfillmentFailed = false;
  // Kargo servis listesi tek sefer çekilir (standart + hızlı politika aynı servisi kullanır)
  let serviceCode: Promise<string> | null = null;
  const sharedService = () => (serviceCode ??= shippingServiceFor(profile, token));

  const [paymentPolicyId, returnPolicyId, fulfillmentPolicyId, merchantLocationKey, merchantLocationKeyTr, fulfillmentPolicyIdFast] =
    await Promise.all([
      findOrCreatePolicy(client, "payment", mp, async () => buildPaymentPolicy(profile)),
      findOrCreatePolicy(
        client,
        "return",
        mp,
        async () => {
          returnVerified = true;
          return buildReturnPolicy(profile);
        },
        async (record) => {
          returnVerified = (await reconcileReturnPolicy(client, record, profile)) !== "failed";
        }
      ),
      findOrCreatePolicy(client, "fulfillment", mp, async () =>
        buildFulfillmentPolicy(profile, await sharedService(), "standard"),
        async (record) => { if (await reconcileFulfillmentPolicy(client, record, profile, await sharedService(), "standard") === "failed") fulfillmentFailed = true; }
      ),
      ensureLocation(client, profile),
      ensureTrLocation(client, mp),
      // Hızlı politika kurulamazsa bağlantıyı/yayını BOZMA — ilanlar standart politikayla gider
      findOrCreatePolicy(client, "fulfillmentFast", mp, async () =>
        buildFulfillmentPolicy(profile, await sharedService(), "fast"),
        async (record) => { if (await reconcileFulfillmentPolicy(client, record, profile, await sharedService(), "fast") === "failed") fulfillmentFailed = true; }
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
      ...(returnVerified && !fulfillmentFailed ? { returnPolicyVersion: RETURN_POLICY_VERSION } : {}),
    },
  });
  return setup;
}
