// Eklenti "takıldı" kararı (SAF — DB/Redis yok). İki kırmızı durum:
//   captcha: sunucuya Amazon doğrulaması bildirildi (durum captcha / dinleniyor) → RDP'den elle geç
//   stuck:   nabız taze AMA yapacak iş varken 15+ dk'dır hiç sonuç gelmedi (eklenti doğrulama sayfasında
//            takılmış olabilir ve bunu bildirememiş olabilir, ör. yeni Amazon "I am human" sayfası)
import type { AgentLiveness } from "./agent-status";
import type { AgentCapacity } from "./capacity";

export type AgentAlert = "captcha" | "stuck" | null;

/** Bu süredir iş bitirmeyen (ve işi olan) eklenti "takıldı" sayılır. */
export const STUCK_MS = 15 * 60_000;
/** Rol bazlı eşik: ASIN toplayıcı her 4 aramada 5-10 dk mola verir; stok yalnız vakti gelen ürüne
 * bakar (iş olsa da arada boş bekleyebilir) → daha uzun eşik, yanlış "takıldı" alarmı olmasın. */
const STUCK_MS_BY_ROLE: Record<string, number> = { stock: 60 * 60_000, asin: 25 * 60_000, product: 20 * 60_000 };
/** Süreç başlangıcı: deploy/yeniden başlatma sonrası Redis'te kayıt yokken herkes "takıldı" görünmesin. */
export const PROCESS_START = new Date();

export const ALERT_TEXT: Record<Exclude<AgentAlert, null>, string> = {
  captcha: "Doğrulamada takıldı — RDP'den girip elle geç",
  stuck: "Takıldı — uzun süredir iş bitirmiyor (Amazon doğrulaması olabilir, RDP'den bak)",
};

export interface AlertInput {
  liveness: AgentLiveness;
  createdAt: Date;
  /** Son başarılı sonuç gönderimi (Redis); kayıt yoksa null. */
  lastWorkAt: Date | null;
  /** Bu rol + site için yapılacak iş var mı (stok: takipteki ürün; ASIN/ürün verisi: kuyruk > 0). */
  hasWork: boolean;
  /** Rol (stock | asin | product) — rol bazlı eşik; yoksa STUCK_MS. */
  role?: string;
  /** Bu andan önceki boşluk sayılmaz (ör. sunucu başlangıcı). */
  watchSince?: Date;
}

export function decideAlert(i: AlertInput, now: Date): AgentAlert {
  if (i.liveness === "captcha" || i.liveness === "resting") return "captcha";
  // Nabız taze değilse zaten "Gecikti / Kapalı" gösterilir; yalnız çalışıyor görünüp iş bitirmeyene bakılır
  if (i.liveness !== "working" || !i.hasWork) return null;
  const nowMs = now.getTime();
  const limit = (i.role && STUCK_MS_BY_ROLE[i.role]) || STUCK_MS;
  // Yeni kurulan eklenti: ilk eşik süresi boyunca takılmış sayılmaz
  if (nowMs - i.createdAt.getTime() < limit) return null;
  const idleSince = Math.max(i.lastWorkAt ? i.lastWorkAt.getTime() : 0, i.watchSince ? i.watchSince.getTime() : 0);
  return nowMs - idleSince >= limit ? "stuck" : null;
}

/** Rol + site için iş var mı? (kapasite satırından) */
export function roleHasWork(role: string, market: string, capacity: Pick<AgentCapacity, "role" | "market" | "workload" | "backlog">[]): boolean {
  const row = capacity.find((c) => c.role === role && c.market === market);
  if (!row) return false;
  return role === "stock" ? row.workload > 0 : row.backlog > 0;
}

export interface AlertAgentRow {
  id: string;
  role: string;
  market: string;
  createdAt: Date;
}

/** Eklenti id → uyarı (yalnız uyarısı olanlar). */
export function buildAlerts(
  rows: (AlertAgentRow & { liveness: AgentLiveness })[],
  capacity: Pick<AgentCapacity, "role" | "market" | "workload" | "backlog">[],
  lastWork: Map<string, Date>,
  now: Date
): Map<string, Exclude<AgentAlert, null>> {
  const out = new Map<string, Exclude<AgentAlert, null>>();
  for (const a of rows) {
    const alert = decideAlert(
      { liveness: a.liveness, createdAt: a.createdAt, lastWorkAt: lastWork.get(a.id) ?? null, hasWork: roleHasWork(a.role, a.market, capacity), role: a.role, watchSince: PROCESS_START },
      now
    );
    if (alert) out.set(a.id, alert);
  }
  return out;
}
