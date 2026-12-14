// Eklentinin "gerçekten iş bitirdiği" son an — şema değişikliği olmadan Redis'te tutulur.
// Nabız (heartbeat) eklenti Amazon doğrulamasında takılıyken de gelir; bu anahtar yalnız
// sonuç gönderimi başarılıysa güncellenir → "nabız taze ama iş bitmiyor" durumu yakalanır.
// Redis yoksa/erişilemezse sessiz geçer (fail-open): yalnız "takıldı" uyarısı çıkmaz.
import Redis from "ioredis";

export const LAST_WORK_TTL_S = 3 * 24 * 3600;
export const lastWorkKey = (agentId: string) => `scanner:lastwork:${agentId}`;

let client: Redis | null = null;
let init = false;

function getClient(): Redis | null {
  if (process.env.NEXT_PHASE === "phase-production-build") return null;
  if (init) return client;
  init = true;
  try {
    client = new Redis(process.env.REDIS_URL ?? "redis://localhost:6379", {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      connectTimeout: 2000, // ilk komut bağlantıyı tetikler; Redis yoksa en çok ~2 sn bekler
      retryStrategy: (times) => (times > 3 ? null : 200),
    });
    client.on("error", () => {
      /* sessiz — Redis yoksa takılma uyarısı çıkmaz, sonuç gönderimi etkilenmez */
    });
  } catch {
    client = null;
  }
  return client;
}

/** Sonuç başarıyla kabul edildi: şimdi = son gerçek iş. Hata fırlatmaz. */
export async function markLastWork(agentId: string, now: Date = new Date()): Promise<void> {
  const r = getClient();
  if (!r) return;
  try {
    await r.set(lastWorkKey(agentId), String(now.getTime()), "EX", LAST_WORK_TTL_S);
  } catch {
    /* Redis hatası iş akışını bozmasın */
  }
}

/** Tek MGET ile: eklenti id → son iş zamanı (kayıt yoksa / Redis yoksa yok). */
export async function getLastWork(agentIds: string[]): Promise<Map<string, Date>> {
  const out = new Map<string, Date>();
  const r = getClient();
  if (!r || agentIds.length === 0) return out;
  try {
    const values = await r.mget(...agentIds.map(lastWorkKey));
    values.forEach((v, i) => {
      const ms = v ? Number(v) : NaN;
      if (Number.isFinite(ms) && ms > 0) out.set(agentIds[i], new Date(ms));
    });
  } catch {
    /* Redis hatası → bilgi yok */
  }
  return out;
}

/** Takıldı bildirimi bir saatte bir (Redis SET NX). Redis yoksa false: bildirim atılmaz. */
export async function claimStuckNotice(agentId: string, windowS = 3600): Promise<boolean> {
  const r = getClient();
  if (!r) return false;
  try {
    return (await r.set(`scanner:stucknotice:${agentId}`, "1", "EX", windowS, "NX")) === "OK";
  } catch {
    return false;
  }
}
