// Tarama eklentileri (VDS'teki Chrome profilleri). Her eklentinin kendi anahtarı var
// (yalnız SHA-256 özeti saklanır), rolü (stock | product | asin | ebay_sales | erank | etsy_rank) ve sitesi (US | UK).
// CAPTCHA: eklenti DOKUNMAZ — bildirir, 30 dk dinlenir; işi kira süresi dolunca diğer
// eklentiler alır. Üst üste gelirse Kaptan'a "elle çöz" haberi gider.

import { createHash, randomBytes, randomInt } from "node:crypto";
import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { notifyOperators, notifyOwner } from "@/lib/ops/notify";

export const SCANNER_ROLES = ["stock", "product", "asin", "ebay_sales", "erank", "etsy_rank"] as const;
export type ScannerRole = (typeof SCANNER_ROLES)[number];
export const SCANNER_MARKETS = ["US", "UK"] as const;
export const ROLE_LABEL: Record<ScannerRole, string> = { stock: "Stok kontrol", product: "Ürün verisi", asin: "ASIN toplayıcı", ebay_sales: "eBay satış okuyucu", erank: "eRank kelime", etsy_rank: "Etsy indirim takip" };
/** Eklentinin gezdiği site; yazılmayan roller Amazon. */
export const ROLE_SITE: Record<string, string> = { ebay_sales: "eBay", erank: "eRank", etsy_rank: "Etsy" };

const KEY_PREFIX = "lean_scan_";
/** Bir eklentinin günlük ortalama kapasitesi (ürün sayfası) — kapasite hesabı için. */
export const DAILY_CAPACITY_PER_AGENT = 1700;
export const ONLINE_MS = 10 * 60_000;
export const CAPTCHA_REST_MS = 30 * 60_000;
/** Bu süre içinde ikinci CAPTCHA → insan çözmeli uyarısı. */
const CAPTCHA_REPEAT_MS = 3 * 3600_000;

export const hashScannerKey = (key: string) => createHash("sha256").update(key).digest("hex");
const utcDay = (d = new Date()) => d.toISOString().slice(0, 10);

const newScannerKey = () => `${KEY_PREFIX}${randomBytes(24).toString("base64url")}`;

/** Karışan harf/rakamlar (0 O 1 I) yok: kod elle de yazılabiliyor. */
const PAIR_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const PAIR_CODE_MS = 24 * 3600_000;
function newPairCode() {
  const part = () => Array.from({ length: 4 }, () => PAIR_ALPHABET[randomInt(PAIR_ALPHABET.length)]).join("");
  return `ETSY-${part()}-${part()}`;
}

/** Tek seferlik kodu kalıcı anahtara çevirir. Kod kullanılmış, yanlış ya da 24 saati geçmişse null. */
export async function pairAgent(code: string, now = new Date()) {
  if (!/^ETSY-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code)) return null;
  const token = newScannerKey();
  const keyHash = hashScannerKey(token);
  const r = await prisma.scannerAgent.updateMany({
    where: { keyHash: hashScannerKey(code), role: "etsy_rank", status: { not: "disabled" }, createdAt: { gt: new Date(now.getTime() - PAIR_CODE_MS) } },
    data: { keyHash, keyHint: token.slice(-4), lastSeenAt: now },
  });
  if (r.count !== 1) return null;
  const agent = await prisma.scannerAgent.findUnique({ where: { keyHash }, select: { id: true, name: true } });
  return agent && { token, agentId: agent.id, name: agent.name };
}

export async function createAgent(input: { name: string; role: ScannerRole; market: string; vds?: string | null }) {
  // Etsy Arayıcı anahtar değil tek seferlik kod ister; asıl anahtarı bağlanınca alır (pairAgent)
  const key = input.role === "etsy_rank" ? newPairCode() : newScannerKey();
  const agent = await prisma.scannerAgent.create({
    data: {
      name: input.name.trim().slice(0, 60),
      role: input.role,
      market: input.market,
      vds: input.vds?.trim().slice(0, 60) || null,
      keyHash: hashScannerKey(key),
      keyHint: key.slice(-4),
    },
    select: { id: true },
  });
  return { id: agent.id, key };
}

export async function authenticateScanner(req: NextRequest) {
  const m = req.headers.get("authorization")?.match(/^Bearer\s+(lean_scan_[A-Za-z0-9_-]{20,})$/);
  if (!m) return null;
  const agent = await prisma.scannerAgent.findUnique({ where: { keyHash: hashScannerKey(m[1]) } });
  if (!agent || agent.status === "disabled") return null;
  return agent;
}

export type ScannerAgentRow = NonNullable<Awaited<ReturnType<typeof authenticateScanner>>>;

/** Nabız: son görülme + sürüm; dinlenme süresi bittiyse tekrar aktif. */
export async function touchAgent(agent: ScannerAgentRow, version: string | null, throttled?: boolean | null) {
  const now = new Date();
  const wake = agent.status === "resting" && agent.restUntil && agent.restUntil < now;
  return prisma.scannerAgent.update({
    where: { id: agent.id },
    data: {
      lastSeenAt: now,
      version: version?.slice(0, 20) ?? agent.version,
      // Eski eklentiler throttled göndermez → mevcut değer kalır
      ...(typeof throttled === "boolean" ? { throttled } : {}),
      ...(wake ? { status: "active", restUntil: null } : {}),
    },
  });
}

export async function recordWork(agentId: string, n: number, current: { countDay: string | null }) {
  if (n <= 0) return;
  const today = utcDay();
  await prisma.scannerAgent.update({
    where: { id: agentId },
    data:
      current.countDay === today
        ? { todayCount: { increment: n }, totalCount: { increment: n }, lastError: null }
        : { todayCount: n, countDay: today, totalCount: { increment: n }, lastError: null },
  });
}

/** CAPTCHA bildirim metinleri; doğrulamanın sitesi role göre. */
export function captchaNoticeTexts(who: string, role: string, repeated: boolean) {
  const site = ROLE_SITE[role] ?? "Amazon";
  if (repeated) {
    const text = `CAPTCHA tekrar çıktı: ${who}. Eklenti durdu. VDS'e uzak masaüstüyle (RDP) bağlanıp ${site} doğrulamasını ELLE geç; eklenti kendisi devam eder (ya da Kaptan Paneli › Eklentiler'den "Devam et" de).`;
    return { operators: text, owner: text };
  }
  return {
    operators: `CAPTCHA: ${who} ${site} doğrulaması istedi; 30 dk dinleniyor, işini diğer eklentiler alıyor. VDS'e RDP ile bağlanıp elle geçebilirsin.`,
    owner: `CAPTCHA: ${who} ${site} doğrulaması istedi; 30 dk dinleniyor.`,
  };
}

export async function reportCaptcha(agent: ScannerAgentRow) {
  const now = new Date();
  const repeated = agent.captchaAt && now.getTime() - agent.captchaAt.getTime() < CAPTCHA_REPEAT_MS;
  const restUntil = new Date(now.getTime() + CAPTCHA_REST_MS);
  await prisma.scannerAgent.update({
    where: { id: agent.id },
    data: { status: repeated ? "captcha" : "resting", captchaAt: now, restUntil: repeated ? null : restUntil },
  });
  // Kiraladığı işler hemen serbest kalsın → diğer eklentiler alsın
  await prisma.product.updateMany({ where: { scanLeasedBy: agent.id }, data: { scanLeaseUntil: null, scanLeasedBy: null } });
  await prisma.scanRequest.updateMany({ where: { leasedBy: agent.id, status: "leased" }, data: { status: "pending", leasedBy: null, leasedUntil: null } });

  // Bildirimde hangi eklenti + hangi VDS olduğu açık yazılır: "VDS-2 · Stok kontrol 7"
  const who = agent.vds ? `${agent.vds} · ${agent.name}` : agent.name;
  const text = captchaNoticeTexts(who, agent.role, Boolean(repeated));
  if (repeated) {
    await notifyOperators(text.operators, { dedupeKey: `captcha.${agent.id}`, dedupeMs: 3600_000 });
    await notifyOwner("urgent", text.owner, { dedupeKey: `captcha.${agent.id}`, dedupeMs: 3600_000 });
  } else {
    const opts = { dedupeKey: `captcha1.${agent.id}`, dedupeMs: 3600_000 };
    await notifyOperators(text.operators, opts);
    await notifyOwner("info", text.owner, opts);
  }
  return { status: repeated ? "captcha" : "resting", restUntil: repeated ? null : restUntil };
}

/**
 * CAPTCHA / doğrulama sayfası bir insan tarafından geçildi (eklenti DOM'u okuyup haber verir):
 * dinlenmedeki ya da CAPTCHA durumundaki eklenti hemen aktif olur. captchaAt KALIR → kısa sürede
 * tekrar çıkarsa "tekrar" tespiti sürer. Başka durumda (active/disabled) hiçbir şey değişmez.
 */
export async function clearCaptcha(agent: ScannerAgentRow) {
  if (agent.status !== "resting" && agent.status !== "captcha") return { cleared: false };
  await prisma.scannerAgent.update({ where: { id: agent.id }, data: { status: "active", restUntil: null } });
  return { cleared: true };
}

export async function listAgents() {
  const rows = await prisma.scannerAgent.findMany({ orderBy: [{ vds: "asc" }, { name: "asc" }], take: 200 });
  const now = Date.now();
  const today = utcDay();
  return rows.map((a) => ({
    id: a.id,
    name: a.name,
    role: a.role,
    roleLabel: ROLE_LABEL[a.role as ScannerRole] ?? a.role,
    market: a.market,
    vds: a.vds,
    keyHint: a.keyHint,
    status: a.status,
    online: Boolean(a.lastSeenAt && now - a.lastSeenAt.getTime() < ONLINE_MS),
    lastSeenAt: a.lastSeenAt,
    version: a.version,
    today: a.countDay === today ? a.todayCount : 0,
    total: a.totalCount,
    restUntil: a.restUntil,
    captchaAt: a.captchaAt,
    lastError: a.lastError,
  }));
}

/** Stok kontrol edilmesi gereken ürün sayısı (site bazında) — kapasite hesabı. */
async function trackedProducts(market: string) {
  return prisma.product.count({
    where: {
      amazonMarket: market,
      listings: { some: { OR: [{ ebayListingId: { not: null }, status: { not: "ended" } }, { status: "active" }] } },
    },
  });
}

export async function scannerSummary() {
  const agents = await listAgents();
  const markets = await Promise.all(
    SCANNER_MARKETS.map(async (market) => {
      const stockAgents = agents.filter((a) => a.role === "stock" && a.market === market && a.status !== "disabled");
      const products = await trackedProducts(market);
      const capacity = stockAgents.length * DAILY_CAPACITY_PER_AGENT;
      return {
        market,
        products,
        stockAgents: stockAgents.length,
        onlineStockAgents: stockAgents.filter((a) => a.online && a.status === "active").length,
        dailyCapacity: capacity,
        // Her ürüne günde en az 1 kez bakılabiliyor mu? (24 saat kuralı)
        enough: products === 0 || capacity >= products,
        needAgents: Math.max(0, Math.ceil(products / DAILY_CAPACITY_PER_AGENT) - stockAgents.length),
      };
    })
  );
  return {
    total: agents.length,
    online: agents.filter((a) => a.online).length,
    captcha: agents.filter((a) => a.status === "captcha" || a.status === "resting").length,
    today: agents.reduce((s, a) => s + a.today, 0),
    markets,
  };
}
