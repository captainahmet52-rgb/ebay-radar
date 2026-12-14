// Eksik kalan eBay mağaza kurulumunu (politikalar + depo konumu) arka planda tamamlar.
//
// Neden var: yeni eBay hesabında "işletme politikaları" programına dahil etme (opt-in)
// başarılı olur ama eBay bunu birkaç dakika işler; hemen ardından politika oluşturma
// başarısız olur. Bağlama anındaki kurulum bu yüzden yarım kalabilir. Bu iş (ops-watch
// "setup-retry", 30 dk'da bir + bağlamadan 10 dk sonra tek seferlik) eksik hesapları
// ilk ilanı BEKLEMEDEN tamamlar. Token ASLA loglanmaz.

import { prisma } from "@/lib/prisma";
import { ensureSellerSetup, syncReturnPolicy } from "@/lib/ebay/policy-setup";
import { RETURN_POLICY_VERSION } from "@/lib/ebay/policy-defaults";

/** Tek çalışmada en fazla kaç hesap denenir (eBay API'sini ve worker'ı boğmamak için). */
export const SETUP_RETRY_BATCH = 25;

const MAX_LOGGED_ERROR_CHARS = 200;

export interface SetupRetryResult {
  checked: number;
  fixed: number;
  failed: number;
}

function shortMessage(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.slice(0, MAX_LOGGED_ERROR_CHARS);
}

/**
 * Politika/konum alanlarından biri boş olan AKTİF hesapların kurulumunu yeniden dener.
 * Sırayla (eşzamanlılık 1) çalışır; bir hesabın hatası diğerlerini durdurmaz.
 * Başarısız hesabın policiesCheckedAt'ı güncellenir → sıralama döner, hep aynı bozuk
 * hesaplar partiyi doldurmaz. (Kurulumu eksik hesap ilan yolunda zaten doğrudan
 * ensureSellerSetup'a gider; needsSetupBackfill yalnız kurulumu TAM hesaplarda
 * devreye girer — bu yüzden bu işaret orada gereken bir denemeyi bastırmaz.)
 */
export async function retryIncompleteSellerSetups(): Promise<SetupRetryResult> {
  const accounts = await prisma.ebayAccount.findMany({
    where: {
      isActive: true,
      OR: [
        { paymentPolicyId: null },
        { returnPolicyId: null },
        { fulfillmentPolicyId: null },
        { merchantLocationKey: null },
      ],
    },
    select: { id: true },
    orderBy: [{ policiesCheckedAt: { sort: "asc", nulls: "first" } }, { createdAt: "asc" }],
    take: SETUP_RETRY_BATCH,
  });

  const result: SetupRetryResult = { checked: accounts.length, fixed: 0, failed: 0 };

  for (const { id } of accounts) {
    try {
      await ensureSellerSetup(id);
      result.fixed += 1;
    } catch (err) {
      result.failed += 1;
      console.warn(`[setup-retry] ${id} başarısız: ${shortMessage(err)}`);
      try {
        await prisma.ebayAccount.update({ where: { id }, data: { policiesCheckedAt: new Date() } });
      } catch (updateErr) {
        console.warn(`[setup-retry] ${id} işaret güncellenemedi: ${shortMessage(updateErr)}`);
      }
    }
  }
  return result;
}

/** İade politikası taramasında sayfa boyutu + tek çalışmada üst sınır (eBay API'sini boğmamak için). */
export const RETURN_SYNC_PAGE = 50;
export const RETURN_SYNC_MAX_PER_RUN = 500;

export interface ReturnSyncResult {
  checked: number;
  updated: number;
  ok: number;
  missing: number;
  failed: number;
}

/**
 * Lean iade politikasını (ücretsiz iade) TÜM aktif mağazalarda bir kez güncel kurala getirir.
 * Seçim: kurulumu tam (returnPolicyId dolu) + returnPolicyVersion < RETURN_POLICY_VERSION.
 * Başarılı mağaza sürümü yükseltir → bir daha seçilmez; başarısız mağaza ertesi günkü çalışmada yeniden denenir.
 * İd imleciyle sayfalanır (başarısız hesap aynı çalışmada döngüye sokmaz); sırayla (eşzamanlılık 1).
 * Günlük "limits" işinden çağrılır. Bir mağazanın hatası diğerlerini durdurmaz.
 */
export async function syncAllReturnPolicies(): Promise<ReturnSyncResult> {
  const result: ReturnSyncResult = { checked: 0, updated: 0, ok: 0, missing: 0, failed: 0 };
  let cursor: string | undefined;
  while (result.checked < RETURN_SYNC_MAX_PER_RUN) {
    const accounts = await prisma.ebayAccount.findMany({
      where: { isActive: true, returnPolicyId: { not: null }, returnPolicyVersion: { lt: RETURN_POLICY_VERSION } },
      select: { id: true },
      orderBy: { id: "asc" },
      take: RETURN_SYNC_PAGE,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    if (accounts.length === 0) break;
    cursor = accounts[accounts.length - 1].id;
    for (const { id } of accounts) {
      result.checked += 1;
      const r = await syncReturnPolicy(id); // asla fırlatmaz
      result[r] += 1;
    }
    if (accounts.length < RETURN_SYNC_PAGE) break;
  }
  return result;
}
