// Kapasite uyarı metinleri (saf — DB yok). Eklentiler sayfası ve Kaptan Bugün sayfasındaki şerit aynı cümleleri kullanır.
// Girdi AgentCapacity'nin küçük bir kesitidir; böylece /api/kaptan/status içindeki hafif kopya da çalışır.

export type AdviceRole = "stock" | "product" | "asin";

export interface AdviceCapacity {
  role: AdviceRole;
  market: string;
  active: number;
  target: number;
  enough: boolean;
  workload?: number;
  perAgentDaily?: number;
  measured?: boolean;
  slow?: boolean;
  backlog?: number;
  backlogDays?: number | null;
  throttled?: number;
}

export interface AdviceAgent {
  name: string;
  serverId: string | null;
  throttled: boolean;
  liveness: string;
}

/** Cümle içinde kullanılan ad ("3 ASIN toplayıcı", "1 stok kontrol"). */
export const ROLE_NOUN: Record<AdviceRole, string> = { stock: "stok kontrol", product: "ürün verisi", asin: "ASIN toplayıcı" };
const BACKLOG_UNIT: Record<AdviceRole, string> = { stock: "ürün", product: "ürün", asin: "kelime" };
const ROLE_ORDER: AdviceRole[] = ["asin", "stock", "product"];

/** Kuyruk bu günden uzun sürüyorsa uyarı çıkar (capacity.ts BACKLOG_CLEAR_DAYS ile aynı). */
const WARN_BACKLOG_DAYS = 2;

export const THROTTLE_FIX =
  "Chrome'u Chrome-Baslat.bat ile aç, RDP'yi X ile kapatma (RDP-Kapat-Calismaya-Devam.bat).";

const fmtInt = (n: number) => n.toLocaleString("tr-TR");

/** "~37 günde" / "100 günden uzun sürede". */
export function fmtDays(days: number): string {
  if (days >= 100) return "100 günden uzun sürede";
  return `~${Math.max(1, Math.ceil(days))} günde`;
}

/** Eksik eklenti sayısı, role göre (US + UK toplanır). Eksik yoksa boş liste. */
export function missingByRole(capacities: AdviceCapacity[]): { role: AdviceRole; count: number }[] {
  return ROLE_ORDER.map((role) => ({
    role,
    count: capacities.filter((c) => c.role === role).reduce((s, c) => s + Math.max(0, c.target - c.active), 0),
  })).filter((m) => m.count > 0);
}

/** Bir rol/site için "kuyruk yavaş" cümlesi; uyarı gerekmiyorsa null. */
export function backlogAdvice(c: AdviceCapacity): string | null {
  const backlog = c.backlog ?? 0;
  if (c.role === "stock" || backlog <= 0) return null;
  const more = Math.max(0, c.target - c.active);
  const unit = BACKLOG_UNIT[c.role];
  const where = `Amazon ${c.market}`;
  if (c.active === 0) {
    return `Kuyrukta ${fmtInt(backlog)} ${unit} var (${where}) ama çalışan ${ROLE_NOUN[c.role]} yok.${more > 0 ? ` ${more} ${ROLE_NOUN[c.role]} ekle.` : ""}`;
  }
  if (c.backlogDays == null || c.backlogDays <= WARN_BACKLOG_DAYS) return null;
  return `Kuyrukta ${fmtInt(backlog)} ${unit} var (${where}) — bu hızla ${fmtDays(c.backlogDays)} biter.${more > 0 ? ` ${more} ${ROLE_NOUN[c.role]} daha ekle.` : ""}`;
}

/** Stok kontrol günde 1 bakışa yetişmiyorsa cümle; yoksa null. */
export function stockAdvice(c: AdviceCapacity): string | null {
  if (c.role !== "stock" || !c.slow) return null;
  const can = c.active * (c.perAgentDaily ?? 0);
  const more = Math.max(0, c.target - c.active);
  return `Amazon ${c.market}: bu hızla günde ~${fmtInt(can)} ürüne bakılıyor, takipte ${fmtInt(c.workload ?? 0)} ürün var.${more > 0 ? ` ${more} stok kontrol daha ekle.` : ""}`;
}

/** Bir rolün bütün uyarı cümleleri (US + UK). */
export function roleAdvice(capacities: AdviceCapacity[], role: AdviceRole): string[] {
  return capacities
    .filter((c) => c.role === role)
    .map((c) => (role === "stock" ? stockAdvice(c) : backlogAdvice(c)))
    .filter((t): t is string => t !== null);
}

/** Chrome'u yavaşlatılan açık eklentilerin sunucu adları (tekrarsız). Sunucusu yoksa eklenti adı. */
export function throttledPlaces(agents: AdviceAgent[], serverNames: Record<string, string>): string[] {
  const names = agents
    .filter((a) => a.throttled && (a.liveness === "working" || a.liveness === "late"))
    .map((a) => (a.serverId ? serverNames[a.serverId] : undefined) ?? a.name);
  return [...new Set(names)];
}

export function throttleWarning(place: string): string {
  return `${place} sunucusunda Chrome yavaşlatılıyor — ${THROTTLE_FIX}`;
}

export interface CapacityBanner {
  tone: "ok" | "missing" | "throttled";
  text: string;
}

/** Kaptan Bugün sayfasındaki tek satırlık şerit. */
export function capacityBanner(capacities: AdviceCapacity[]): CapacityBanner {
  const missing = missingByRole(capacities);
  if (missing.length > 0) {
    return { tone: "missing", text: `Eklenti eksik: ${missing.map((m) => `${m.count} ${ROLE_NOUN[m.role]}`).join(", ")} ekle` };
  }
  const throttled = capacities.reduce((s, c) => s + (c.throttled ?? 0), 0);
  if (throttled > 0) {
    return { tone: "throttled", text: `${throttled} eklentide Chrome yavaşlatılıyor — ${THROTTLE_FIX}` };
  }
  return { tone: "ok", text: "Sistem güvenli ✓ — eklentiler yetiyor" };
}
