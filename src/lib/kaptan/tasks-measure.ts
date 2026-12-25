// Kaptan Paneli → Görevler: otomatik iş ölçümü (SAF — DB yok, test edilebilir).
// Anlık görüntüden (eklentiler, sunucular, kapasite, bekleyen elle siparişler) "sorun" listesi çıkar;
// runTaskWatch bu listeyi açık görevlerle karşılaştırıp aç / kapat / güncelle kararını verir.
import type { AgentLiveness } from "./agent-status";

export type TaskPriority = "normal" | "urgent";

export type TaskKind =
  | "agent_down"
  | "agent_captcha"
  | "agent_idle"
  | "server_down"
  | "capacity"
  | "order_overdue"
  | "manual";

/** Otomatik ölçümle açılıp kapanan türler (manual hariç). */
export const AUTO_KINDS: readonly TaskKind[] = ["agent_down", "agent_captcha", "agent_idle", "server_down", "capacity", "order_overdue"];

export interface Problem {
  dedupeKey: string;
  kind: TaskKind;
  title: string;
  howTo: string;
  priority: TaskPriority;
}

export interface SnapshotAgent {
  id: string;
  name: string;
  role: string;
  market: string;
  status: string;
  serverId: string | null;
  lastSeenAt: Date | null;
  createdAt: Date;
  totalCount: number;
  liveness: AgentLiveness;
}

export interface SnapshotServer {
  id: string;
  name: string;
  /** active | closed */
  status: string;
}

export interface SnapshotCapacity {
  role: "stock" | "product" | "asin";
  market: "US" | "UK";
  active: number;
  total: number;
  target: number;
  enough: boolean;
}

export interface SnapshotOrder {
  id: string;
  createdAt: Date;
}

export interface Snapshot {
  now: Date;
  agents: SnapshotAgent[];
  servers: SnapshotServer[];
  capacities: SnapshotCapacity[];
  /** Elle bakılacak (Kaptan'ın vermesi gereken) siparişler */
  manualOrders: SnapshotOrder[];
}

export const AGENT_DOWN_LOOKBACK_MS = 7 * 86_400_000;
export const AGENT_IDLE_AFTER_MS = 60 * 60_000;
export const ORDER_OVERDUE_HOURS = 24;
export const SERVER_DOWN_MIN_AGENTS = 2;

const ROLE_TR: Record<string, string> = { stock: "Stok kontrol", product: "Ürün verisi", asin: "ASIN toplayıcı", ebay_sales: "eBay satış okuyucu", erank: "eRank kelime", etsy_rank: "Etsy indirim takip" };
const roleLabel = (r: string) => ROLE_TR[r] ?? r;

const RDP_STEPS =
  "1) Bilgisayarında \"Uzak Masaüstü Bağlantısı\"nı (Remote Desktop) aç ve ilgili sunucuya (Sunucular sekmesindeki IP) bağlan. ";

/** Eklentinin baktığı site (küçük harf adres); yazılmayan roller Amazon. */
function siteOf(a: SnapshotAgent) {
  if (a.role === "erank") return { name: "eRank", lower: "erank", host: "members.erank.com" };
  if (a.role === "etsy_rank") return { name: "Etsy", lower: "etsy", host: "etsy.com" };
  const ebay = a.role === "ebay_sales";
  return { name: ebay ? "eBay" : "Amazon", lower: ebay ? "ebay" : "amazon", host: ebay ? (a.market === "UK" ? "ebay.co.uk" : "ebay.com") : a.market === "UK" ? "amazon.co.uk" : "amazon.com" };
}

function agentDownHowTo(a: SnapshotAgent): string {
  const site = siteOf(a);
  return (
    `${RDP_STEPS}` +
    `2) Chrome açık mı bak. Kapalıysa masaüstündeki Chrome'u aç (ilgili profil: ${a.name}). ` +
    `3) Açık bir ${site.lower} sekmesi olmalı; yoksa ${site.lower} sitesini (${site.host}) yeni sekmede aç. ` +
    `4) Sağ üstteki eklenti simgesine tıkla, \"Başlat\" düğmesine bas. ` +
    `5) Birkaç dakika sonra \"Yaptım\"a bas — sistem eklentinin tekrar çalıştığını kendisi kontrol eder. ` +
    `Sunucuya bağlanamıyorsan admin'e haber ver.`
  );
}

function agentCaptchaHowTo(a: SnapshotAgent): string {
  const site = siteOf(a);
  return (
    `${RDP_STEPS}` +
    `2) Chrome'da (${a.name}) ${site.lower} sekmesine bak: \"Robot musun?\" / resim doğrulama ekranı çıkmış olmalı. ` +
    `3) Doğrulamayı kendin elle geç (sistem CAPTCHA'yı ASLA otomatik çözmez). ` +
    `4) Sayfa normale dönünce eklenti simgesinden \"Başlat\"a bas. ` +
    `5) \"Yaptım\"a bas. Aynı eklenti sık sık CAPTCHA'ya düşüyorsa admin'e haber ver.`
  );
}

function agentIdleHowTo(a: SnapshotAgent): string {
  const site = siteOf(a);
  return (
    `Eklenti (${a.name}) sisteme bağlanmış ama henüz hiç ürün göndermedi. ` +
    `${RDP_STEPS}` +
    `2) Eklenti ayarında doğru anahtarın girili olduğundan ve rolün (${roleLabel(a.role)}, ${a.market}) doğru seçildiğinden emin ol. ` +
    `3) Chrome'da ${site.lower} sekmesi açık olsun, eklenti simgesinden \"Başlat\"a bas. ` +
    `4) 5-10 dakika bekle, sonra \"Yaptım\"a bas.`
  );
}

function serverDownHowTo(s: SnapshotServer, names: string[]): string {
  return (
    `${s.name} sunucusundaki bütün eklentiler (${names.join(", ")}) kapalı — sunucu kapanmış ya da internet kesilmiş olabilir. ` +
    `1) Sunucuya uzak masaüstüyle (RDP) bağlanmayı dene. ` +
    `2) Bağlanamıyorsan: sunucu sağlayıcısının paneline gir (Sunucular sekmesinde sağlayıcı yazıyor) ve sunucuyu yeniden başlat; ya da admin'e hemen haber ver. ` +
    `3) Bağlanabiliyorsan Chrome'u aç, her eklentide \"Başlat\"a bas. ` +
    `4) \"Yaptım\"a bas — sistem eklentilerin geri geldiğini kontrol eder.`
  );
}

function capacityHowTo(role: string, market: string, missing: number): string {
  return (
    `${roleLabel(role)} (${market}) için ${missing} eklenti daha çalışmalı. ` +
    `1) Sunucuya uzak masaüstüyle (RDP) bağlan. ` +
    `2) Kapalı duran ${roleLabel(role)} eklentisi varsa Chrome'unu aç ve \"Başlat\"a bas. ` +
    `3) Hepsi açıksa Eklentiler sekmesinden yeni eklenti ekle (rol: ${roleLabel(role)}, site: ${market}), çıkan anahtarı yeni Chrome profilindeki eklentiye gir. ` +
    `4) \"Yaptım\"a bas — kapasite yeniden ölçülür.`
  );
}

function ordersOverdueHowTo(): string {
  return (
    "Siparişler sekmesine git, kırmızı \"24 saat geçti\" etiketli siparişlerden başla. " +
    "Her biri için: \"Ben veriyorum\"a bas, adresi kopyala, şirket Amazon hesabından siparişi ver, sipariş numarasını ve ödeme toplamını yaz. " +
    "Geç kalan siparişler mağazanın puanını düşürür — bunlar bugünün en önemli işi."
  );
}

/** Verilen anlık görüntüden o an geçerli bütün sorunlar. Sıra: acil önce. */
export function measureProblems(snap: Snapshot): Problem[] {
  const out: Problem[] = [];
  const nowMs = snap.now.getTime();
  const activeServers = snap.servers.filter((s) => s.status !== "closed");

  // 1) Sunucu çökmüş: sunucuya bağlı (kapatılmamış) eklentilerin hepsi "down" (en az 2 tane)
  const downServerIds = new Set<string>();
  for (const s of activeServers) {
    const live = snap.agents.filter((a) => a.serverId === s.id && a.liveness !== "disabled");
    if (live.length >= SERVER_DOWN_MIN_AGENTS && live.every((a) => a.liveness === "down")) {
      downServerIds.add(s.id);
      out.push({
        dedupeKey: `server_down:${s.id}`,
        kind: "server_down",
        title: `${s.name} çökmüş görünüyor — ${live.length} eklentinin hepsi kapalı`,
        howTo: serverDownHowTo(s, live.map((a) => a.name)),
        priority: "urgent",
      });
    }
  }

  for (const a of snap.agents) {
    if (a.liveness === "disabled") continue;

    // 2) CAPTCHA: acil, elle geçilecek
    if (a.liveness === "captcha") {
      out.push({
        dedupeKey: `agent_captcha:${a.id}`,
        kind: "agent_captcha",
        title: `${a.name} CAPTCHA'ya düştü — RDP ile bağlanıp elle geç`,
        howTo: agentCaptchaHowTo(a),
        priority: "urgent",
      });
      continue;
    }

    // 3) Eklenti kapandı (son 7 günde görülmüş olmalı; sunucu zaten çökmüşse tek görev yeter)
    if (a.liveness === "down") {
      const seenRecently = a.lastSeenAt && nowMs - a.lastSeenAt.getTime() <= AGENT_DOWN_LOOKBACK_MS;
      if (seenRecently && !(a.serverId && downServerIds.has(a.serverId))) {
        out.push({
          dedupeKey: `agent_down:${a.id}`,
          kind: "agent_down",
          title: `${siteOf(a).name} tarayıcı · ${a.name} kapandı`,
          howTo: agentDownHowTo(a),
          priority: "normal",
        });
      }
      continue;
    }

    // 4) Bağlı ama ürün göndermiyor
    if (a.liveness === "working" && a.totalCount === 0 && nowMs - a.createdAt.getTime() > AGENT_IDLE_AFTER_MS) {
      out.push({
        dedupeKey: `agent_idle:${a.id}`,
        kind: "agent_idle",
        title: `Yeni eklenti bağlı ama ürün göndermiyor: ${a.name}`,
        howTo: agentIdleHowTo(a),
        priority: "normal",
      });
    }
  }

  // 5) Kapasite yetersiz
  for (const c of snap.capacities) {
    if (c.enough) continue;
    const missing = Math.max(1, c.target - c.active);
    out.push({
      dedupeKey: `capacity:${c.role}:${c.market}`,
      kind: "capacity",
      title: `${roleLabel(c.role)} (${c.market}): ${missing} eklenti daha aç (hedef ${c.target})`,
      howTo: capacityHowTo(c.role, c.market, missing),
      priority: "normal",
    });
  }

  // 6) 24 saati geçen elle siparişler (tek görev)
  const overdue = snap.manualOrders.filter((o) => nowMs - o.createdAt.getTime() > ORDER_OVERDUE_HOURS * 3_600_000);
  if (overdue.length > 0) {
    out.push({
      dedupeKey: "order_overdue",
      kind: "order_overdue",
      title: `${overdue.length} sipariş 24 saati geçti — hemen ver`,
      howTo: ordersOverdueHowTo(),
      priority: "urgent",
    });
  }

  return out.sort((a, b) => Number(b.priority === "urgent") - Number(a.priority === "urgent"));
}

export interface OpenTaskLite {
  id: string;
  dedupeKey: string;
  kind: string;
  title: string;
  howTo: string;
  priority: string;
}

export interface SyncDecision {
  /** Yeni açılacak sorunlar (açık görevi yok) */
  toOpen: Problem[];
  /** Sorun kalktı → "kendiliğinden düzeldi" */
  toResolve: string[];
  /** Sorun sürüyor ama başlık/metin/öncelik değişti */
  toUpdate: { id: string; title: string; howTo: string; priority: TaskPriority }[];
}

/**
 * Ölçülen sorunlar ↔ açık görevler. Aynı dedupeKey'e tek açık görev; elle (manual) görevlere dokunulmaz.
 */
export function decideSync(open: OpenTaskLite[], problems: Problem[]): SyncDecision {
  const byKey = new Map(problems.map((p) => [p.dedupeKey, p]));
  const seen = new Set<string>();
  const toResolve: string[] = [];
  const toUpdate: SyncDecision["toUpdate"] = [];

  for (const t of open) {
    if (t.kind === "manual") continue;
    const p = byKey.get(t.dedupeKey);
    if (!p || seen.has(t.dedupeKey)) {
      // sorun yok ya da aynı anahtarın ikinci (kopya) açık görevi → kapat
      toResolve.push(t.id);
      continue;
    }
    seen.add(t.dedupeKey);
    if (p.title !== t.title || p.howTo !== t.howTo || p.priority !== t.priority) {
      toUpdate.push({ id: t.id, title: p.title, howTo: p.howTo, priority: p.priority });
    }
  }

  const openKeys = new Set(open.filter((t) => t.kind !== "manual").map((t) => t.dedupeKey));
  const toOpen = problems.filter((p) => !openKeys.has(p.dedupeKey));
  return { toOpen, toResolve, toUpdate };
}

/** Tek bir görevin sorunu hâlâ sürüyor mu? Sürüyorsa güncel ölçüm döner. */
export function stillProblem(dedupeKey: string, problems: Problem[]): Problem | null {
  return problems.find((p) => p.dedupeKey === dedupeKey) ?? null;
}

/** "Gecikme" rozeti için: açılışından bu yana tam gün sayısı. */
export function daysOpen(openedAt: Date, now: Date): number {
  return Math.max(0, Math.floor((now.getTime() - openedAt.getTime()) / 86_400_000));
}

export interface Weather {
  key: "calm" | "windy" | "storm";
  title: string;
  text: string;
}

/** Bugün ekranının durum başlığı: açık / acil görev sayısına göre. */
export function weatherFromCounts(open: number, urgent: number): Weather {
  if (urgent > 0) return { key: "storm", title: "Fırtına", text: `${urgent} acil iş var — önce onlar` };
  if (open > 0) return { key: "windy", title: "Rüzgâr var", text: `${open} iş var, hiçbiri acil değil. Sırayla gidelim.` };
  return { key: "calm", title: "Sakin deniz", text: "Bugün her şey yolunda" };
}

export function weatherFor(open: { priority: string }[]): Weather {
  return weatherFromCounts(open.length, open.filter((t) => t.priority === "urgent").length);
}
