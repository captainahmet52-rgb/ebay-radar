// Depoyu eklenti aramalarından SAATLİK otomatik doldurma — ince kabuk.
// Seçim/filtre mantığı (VeRO, tekrar, fiyat/puan) depot-seed.ts + depot-seed-db.ts'te; burada
// yalnız env ayarı + admin düğmesiyle AYNI applySeed'i çağırma + sonucu açıklayan günlük satırı var.
import { applySeed } from "@/lib/depot-seed-db";
import { clampSeedLimit, type SeedCounts } from "@/lib/depot-seed";

/** Saatlik otomatik doldurmada varsayılan ürün sayısı (admin düğmesinin 500'ünden temkinli). */
export const AUTO_SEED_DEFAULT_LIMIT = 200;

export interface AutoSeedConfig {
  enabled: boolean;
  limit: number;
}

export interface AutoSeedResult {
  ran: boolean;
  created: number;
  message: string;
}

type EnvLike = Readonly<Record<string, string | undefined>>;

/** DEPOT_AUTO_SEED_ENABLED ("false" kapatır, varsayılan açık) + DEPOT_AUTO_SEED_LIMIT (varsayılan 200, azami değere kırpılır). */
export function parseAutoSeedConfig(env: EnvLike = process.env): AutoSeedConfig {
  const enabled = (env.DEPOT_AUTO_SEED_ENABLED ?? "").trim().toLowerCase() !== "false";
  const raw = (env.DEPOT_AUTO_SEED_LIMIT ?? "").trim();
  const parsed = raw === "" ? Number.NaN : Number(raw);
  const limit = Number.isFinite(parsed) ? clampSeedLimit(parsed) : AUTO_SEED_DEFAULT_LIMIT;
  return { enabled, limit };
}

/** Hiçbir ürün eklenmediyse sebebini düz Türkçeyle söyler. */
function explainZero(c: SeedCounts): string {
  if (c.scannedRows === 0) return "bitmiş eklenti araması yok";
  if (c.eligible === 0) return "aramalardaki hiçbir ürün fiyat/puan/yorum filtresini geçmedi";
  const fresh = c.eligible - c.alreadyInDepot;
  if (fresh <= 0) return "uygun ürünlerin hepsi zaten depoda";
  if (c.veroSkipped >= fresh) return "yeni ürünlerin hepsi marka/VeRO riski nedeniyle elendi";
  return "uygun yeni ürün çıkmadı";
}

export async function runDepotAutoSeed(env: EnvLike = process.env): Promise<AutoSeedResult> {
  const cfg = parseAutoSeedConfig(env);
  if (!cfg.enabled) {
    const message = "depot-auto-seed kapalı (DEPOT_AUTO_SEED_ENABLED=false)";
    console.info(`[depot-auto-seed] ${message}`);
    return { ran: false, created: 0, message };
  }

  const result = await applySeed(cfg.limit);
  const c = result.counts;
  const stats =
    `limit=${cfg.limit} taranan_arama=${c.scannedRows} uygun=${c.eligible} ` +
    `zaten_depoda=${c.alreadyInDepot} vero_elenen=${c.veroSkipped}`;
  const message =
    result.created > 0
      ? `eklenen=${result.created} ${stats}`
      : `0 eklendi (${explainZero(c)}) ${stats}`;
  console.info(`[depot-auto-seed] ${message}`);
  return { ran: true, created: result.created, message };
}
