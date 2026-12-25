// AI Yardımcı için sistem anlık görüntüsü.
// Gizlilik: telefon, e-posta, token/anahtar, alıcı adı/adresi, para tutarı, satıcı bilgisi ASLA girmez.
// Formatlayıcı SAF (testli); loader veritabanından yalnız izin verilen alanları okur.

export interface SnapshotAgent {
  name: string;
  role: string;
  market: string;
  status: string;
  lastSeenAt: Date | null;
  todayCount: number;
  totalCount: number;
  lastError: string | null;
  serverName: string | null;
}
export interface SnapshotServer {
  name: string;
  ip: string | null;
  provider: string | null;
  status: string;
}
export interface SnapshotTask {
  title: string;
  priority: string;
  openedAt: Date;
}
export interface SnapshotQueueRow {
  kind: string;
  status: string;
  count: number;
}
export interface SnapshotData {
  now: Date;
  agents: SnapshotAgent[];
  servers: SnapshotServer[];
  tasks: SnapshotTask[];
  /** Elle verilmesi bekleyen siparişlerin yaşları (saat), en eskiden yeniye */
  manualOrderAgesHours: number[];
  queue: SnapshotQueueRow[];
}

const ONLINE_MS = 10 * 60_000;
const TEXT_MAX = 200;
const MAX_OLDEST_ORDERS = 5;

const ROLE_TR: Record<string, string> = { stock: "stok kontrol", product: "ürün verisi", asin: "ASIN toplayıcı", ebay_sales: "eBay satış okuyucu", erank: "eRank kelime", etsy_rank: "Etsy indirim takip" };
const STATUS_TR: Record<string, string> = {
  active: "aktif",
  captcha: "CAPTCHA bekliyor",
  resting: "dinlenmede",
  disabled: "kapalı",
  closed: "kapalı",
};
const KIND_TR: Record<string, string> = { product: "ürün verisi", keyword: "ASIN arama" };
const QUEUE_STATUS_TR: Record<string, string> = { pending: "bekliyor", leased: "işleniyor", failed: "hatalı" };

/** Serbest metinden kişisel veri / gizli değer / para ayıklar (hata mesajları, başlıklar için). */
export function redactText(text: string | null | undefined): string | null {
  if (!text) return null;
  const cleaned = text
    .replace(/https?:\/\/\S+/gi, "[bağlantı]")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[e-posta]")
    .replace(/[$£€]\s?\d[\d.,]*/g, "…")
    .replace(/\+?\d[\d\s().-]{7,}\d/g, "[sayı]")
    .replace(/\b[A-Za-z0-9_-]{24,}\b/g, "[gizli]")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.length > TEXT_MAX ? `${cleaned.slice(0, TEXT_MAX)}…` : cleaned;
}

export function relativeTime(at: Date | null, now: Date): string {
  if (!at) return "hiç görülmedi";
  const sec = Math.max(0, Math.round((now.getTime() - at.getTime()) / 1000));
  if (sec < 60) return "az önce";
  const min = Math.round(sec / 60);
  if (min < 60) return `${min} dk önce`;
  const hr = Math.round(min / 60);
  if (hr < 48) return `${hr} sa önce`;
  return `${Math.round(hr / 24)} gün önce`;
}

function line(s: string): string {
  return `- ${s}`;
}

export function formatSnapshot(d: SnapshotData): string {
  const out: string[] = [];

  out.push("## Eklentiler (tarama ajanları)");
  if (d.agents.length === 0) out.push("Kayıtlı eklenti yok.");
  for (const a of d.agents) {
    const online = a.lastSeenAt && d.now.getTime() - a.lastSeenAt.getTime() < ONLINE_MS;
    const parts = [
      `${a.name} (${ROLE_TR[a.role] ?? a.role}, ${a.market})`,
      `durum: ${STATUS_TR[a.status] ?? a.status}`,
      `${online ? "ÇEVRİMİÇİ" : "ÇEVRİMDIŞI"}, son sinyal ${relativeTime(a.lastSeenAt, d.now)}`,
      `bugün ${a.todayCount} / toplam ${a.totalCount}`,
    ];
    if (a.serverName) parts.push(`sunucu: ${redactText(a.serverName)}`);
    const err = redactText(a.lastError);
    if (err) parts.push(`son hata: ${err}`);
    out.push(line(parts.join(" · ")));
  }

  out.push("", "## Sunucular");
  if (d.servers.length === 0) out.push("Kayıtlı sunucu yok.");
  for (const s of d.servers) {
    out.push(line([redactText(s.name), s.ip ? `IP ${s.ip}` : null, s.provider ? redactText(s.provider) : null, `durum: ${STATUS_TR[s.status] ?? s.status}`].filter(Boolean).join(" · ")));
  }

  out.push("", "## Açık Kaptan görevleri");
  if (d.tasks.length === 0) out.push("Açık görev yok.");
  for (const t of d.tasks) {
    const ageH = Math.max(0, Math.round((d.now.getTime() - t.openedAt.getTime()) / 3600_000));
    out.push(line(`${redactText(t.title)} · ${t.priority === "urgent" ? "ACİL" : "normal"} · ${ageH} saattir açık`));
  }

  out.push("", "## Elle verilmesi bekleyen siparişler");
  if (d.manualOrderAgesHours.length === 0) {
    out.push("Bekleyen yok.");
  } else {
    const oldest = d.manualOrderAgesHours.slice(0, MAX_OLDEST_ORDERS).map((h) => `${h} sa`).join(", ");
    out.push(line(`${d.manualOrderAgesHours.length} sipariş bekliyor · en eskiler: ${oldest}`));
  }

  out.push("", "## Tarama kuyruğu");
  if (d.queue.length === 0) out.push("Kuyruk boş.");
  for (const q of d.queue) {
    out.push(line(`${KIND_TR[q.kind] ?? q.kind}: ${q.count} ${QUEUE_STATUS_TR[q.status] ?? q.status}`));
  }

  return out.join("\n");
}

// ─── Loader ────────────────────────────────────────────────────────────────
const AGENT_TAKE = 100;
const SERVER_TAKE = 50;
const TASK_TAKE = 20;
const ORDER_TAKE = 200;

export async function loadSnapshotData(now: Date = new Date()): Promise<SnapshotData> {
  const { prisma } = await import("@/lib/prisma");
  const today = now.toISOString().slice(0, 10);

  const [agents, servers, tasks, orders, queueRows] = await Promise.all([
    prisma.scannerAgent.findMany({
      orderBy: { name: "asc" },
      take: AGENT_TAKE,
      select: { name: true, role: true, market: true, status: true, lastSeenAt: true, todayCount: true, countDay: true, totalCount: true, lastError: true, serverId: true, vds: true },
    }),
    prisma.kaptanServer.findMany({ orderBy: { name: "asc" }, take: SERVER_TAKE, select: { id: true, name: true, ip: true, provider: true, status: true } }),
    prisma.kaptanTask.findMany({ where: { status: "open" }, orderBy: { openedAt: "asc" }, take: TASK_TAKE, select: { title: true, priority: true, openedAt: true } }),
    prisma.order.findMany({
      where: {
        managedStatus: { in: ["awaiting_admin", "bot_check"] },
        amazonOrderId: null,
        trackingNumber: null,
        fulfillmentStatus: { notIn: ["cancelled", "fulfilled"] },
      },
      orderBy: { createdAt: "asc" },
      take: ORDER_TAKE,
      select: { createdAt: true },
    }),
    prisma.scanRequest.groupBy({ by: ["kind", "status"], where: { status: { in: ["pending", "leased", "failed"] } }, _count: { _all: true } }),
  ]);

  const serverName = new Map(servers.map((s) => [s.id, s.name]));
  return {
    now,
    agents: agents.map((a) => ({
      name: a.name,
      role: a.role,
      market: a.market,
      status: a.status,
      lastSeenAt: a.lastSeenAt,
      todayCount: a.countDay === today ? a.todayCount : 0,
      totalCount: a.totalCount,
      lastError: a.lastError,
      serverName: (a.serverId ? serverName.get(a.serverId) : null) ?? a.vds ?? null,
    })),
    servers: servers.map((s) => ({ name: s.name, ip: s.ip, provider: s.provider, status: s.status })),
    tasks,
    manualOrderAgesHours: orders.map((o) => Math.max(0, Math.round((now.getTime() - o.createdAt.getTime()) / 3600_000))),
    queue: queueRows.map((q) => ({ kind: q.kind, status: q.status, count: q._count._all })),
  };
}

export async function buildSnapshot(now: Date = new Date()): Promise<string> {
  return formatSnapshot(await loadSnapshotData(now));
}
