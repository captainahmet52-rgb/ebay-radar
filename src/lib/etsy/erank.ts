// eRank kelime deposu: kuyruk (kiralama), sonuç kaydı, katalog tohumlama, yazıya verilecek iyi kelimeler.
import { prisma } from "@/lib/prisma";
import { chunk, DB_CHUNK, DB_CONCURRENCY, runBatched } from "@/lib/batch";
import { ETSY_CATALOG } from "@/lib/etsy-catalog";
import { radarKeyword } from "@/lib/etsy/radar-keywords";
import { clearCaptcha, recordWork, reportCaptcha, type ScannerAgentRow } from "@/lib/scanner/agents";
import {
  cleanKeyword,
  FALLBACK_DAILY_CAP,
  isGoodKeyword,
  LEASE_MS,
  MAX_ATTEMPTS,
  paceWaitMs,
  parseErankPayload,
  quotaExhausted,
  REFRESH_DAYS,
  secondsToNextUtcDay,
  utcDay,
  type ErankPayload,
  type KeywordRow,
} from "@/lib/etsy/erank-core";

export const PROMPT_KEYWORDS = 25;
const LOGIN_ERROR = "eRank girişi gerekli";

export type NextStep = { action: "search"; keyword: string } | { action: "wait"; reason: string; seconds: number };
const wait = (reason: string, seconds = 300): NextStep => ({ action: "wait", reason, seconds });

/** Süresi dolan kiralar kuyruğa döner; hakkı biten kelime "failed" olur. */
async function releaseExpired(now: Date) {
  const expired = { status: "leased", leasedUntil: { lt: now } };
  await prisma.etsyKeywordQuery.updateMany({ where: { ...expired, attempts: { gte: MAX_ATTEMPTS } }, data: { status: "failed", searchedAt: now, error: "Sonuç gelmedi" } });
  await prisma.etsyKeywordQuery.updateMany({ where: expired, data: { status: "pending" } });
}

export function catalogKeywords() {
  return ETSY_CATALOG.flatMap(({ name, subCategories }) =>
    subCategories.flatMap((sub) => {
      const keyword = cleanKeyword(radarKeyword(name, sub));
      return keyword ? [{ keyword, category: name, subCategory: sub, source: "catalog" }] : [];
    })
  );
}

/** Kuyruk boşken: katalogdaki yeni kelimeler eklenir, 30 günü geçenler yeniden sıraya girer. */
async function refill(now: Date) {
  for (const part of chunk(catalogKeywords(), DB_CHUNK)) await prisma.etsyKeywordQuery.createMany({ data: part, skipDuplicates: true });
  await prisma.etsyKeywordQuery.updateMany({
    where: { status: { in: ["done", "failed"] }, searchedAt: { lt: new Date(now.getTime() - REFRESH_DAYS * 86_400_000) } },
    data: { status: "pending", attempts: 0, createdAt: now },
  });
}

async function claim(agentId: string, now: Date): Promise<string | null> {
  const candidates = await prisma.etsyKeywordQuery.findMany({
    where: { status: "pending" },
    // source ters alfabetik: product > manual > catalog
    orderBy: [{ source: "desc" }, { createdAt: "asc" }],
    take: 5,
    select: { keyword: true },
  });
  for (const { keyword } of candidates) {
    const r = await prisma.etsyKeywordQuery.updateMany({
      where: { keyword, status: "pending" },
      data: { status: "leased", leasedBy: agentId, leasedUntil: new Date(now.getTime() + LEASE_MS), attempts: { increment: 1 } },
    });
    if (r.count === 1) return keyword;
  }
  return null;
}

export async function nextKeyword(agent: ScannerAgentRow, resume: boolean, now = new Date()): Promise<NextStep> {
  let status = agent.status;
  if (resume) {
    // Kullanıcı "Başlat"a bastı: doğrulamayı / girişi elle halletti
    if ((await clearCaptcha(agent)).cleared) status = "active";
    if (agent.lastError === LOGIN_ERROR) await prisma.scannerAgent.update({ where: { id: agent.id }, data: { lastError: null } });
  } else if (agent.lastError === LOGIN_ERROR) {
    return wait(`${LOGIN_ERROR}: giriş yapıp Başlat'a bas`);
  }
  if (status !== "active") return wait("Doğrulama beklemesinde");
  if (quotaExhausted(agent, now)) return wait("Günlük eRank hakkı bitti; yarın (UTC) devam", secondsToNextUtcDay(now));

  // Kira bilgisi iş bitince de kalır: son aramanın başlangıcı buradan okunur
  const last = await prisma.etsyKeywordQuery.findFirst({ where: { leasedBy: agent.id }, orderBy: { leasedUntil: "desc" }, select: { leasedUntil: true } });
  const ms = paceWaitMs(last?.leasedUntil ? new Date(last.leasedUntil.getTime() - LEASE_MS) : null, now);
  if (ms > 0) return wait("Sıradaki arama bekleniyor", Math.ceil(ms / 1000));

  await releaseExpired(now);
  let keyword = await claim(agent.id, now);
  if (!keyword) {
    await refill(now);
    keyword = await claim(agent.id, now);
  }
  return keyword ? { action: "search", keyword } : wait("Kuyrukta kelime yok");
}

/** Durdur: elindeki kira deneme sayılmadan kuyruğa döner. */
export async function releaseAgentKeywords(agentId: string) {
  await prisma.etsyKeywordQuery.updateMany({ where: { leasedBy: agentId, status: "leased" }, data: { status: "pending", attempts: { decrement: 1 } } });
}

export interface ErankResult {
  keyword: string;
  state: "ok" | "login" | "blocked" | "quota" | "error";
  payload?: ErankPayload;
  quota?: { used?: number; limit?: number; exceeded?: boolean } | null;
  note?: string;
}

function upsertRow(row: KeywordRow, query: string, category: string | null, subCategory: string | null) {
  const full = row.avgSearches !== null && row.competition !== null && row.difficulty !== null;
  // Güncellemede boş gelen alan eski değerin üstüne yazılmaz
  const known = Object.fromEntries(Object.entries({ ...row, category, subCategory }).filter(([, v]) => v !== null));
  return prisma.etsyKeyword.upsert({
    where: { keyword: row.keyword },
    create: { ...row, query, category, subCategory, good: isGoodKeyword(row) },
    update: { ...known, query, ...(full ? { good: isGoodKeyword(row) } : {}) },
  });
}

async function saveQuota(agent: ScannerAgentRow, quota: ErankResult["quota"], counted: boolean, exhausted: boolean, now: Date) {
  const today = utcDay(now);
  const sameDay = agent.countDay === today;
  const limit = quota?.limit ?? agent.quotaLimit;
  let used = Math.max(quota?.used ?? 0, (sameDay ? agent.quotaUsed ?? 0 : 0) + (counted ? 1 : 0));
  if (exhausted || quota?.exceeded) {
    // Sınır bilinmiyorsa 0 yazılmaz (ertesi gün de kilitli kalırdı); temkinli üst sınırla bugün kapatılır
    used = Math.max(used, limit ?? FALLBACK_DAILY_CAP);
  }
  await prisma.scannerAgent.update({
    where: { id: agent.id },
    // Gün değiştiyse sayaç bugüne alınır: hak bilgisi "bugünün" sayılır
    data: { quotaUsed: used, quotaLimit: limit, ...(sameDay || counted ? {} : { countDay: today, todayCount: 0 }) },
  });
}

export async function saveResult(agent: ScannerAgentRow, result: ErankResult, now = new Date()) {
  const where = { keyword: result.keyword, leasedBy: agent.id, status: "leased" };
  const query = await prisma.etsyKeywordQuery.findFirst({ where });
  if (!query) return { state: "ignored", rows: 0, good: 0 };

  const rows = result.state === "ok" ? parseErankPayload(query.keyword, result.payload ?? {}) : [];
  const counted = result.state === "ok" || result.state === "error";
  const note = result.note?.slice(0, 200) ?? null;
  let state: string = result.state;
  let error = note;

  if (counted) await recordWork(agent.id, 1, agent);
  await saveQuota(agent, result.quota, counted, result.state === "quota", now);

  if (rows.length) {
    await runBatched(rows, DB_CONCURRENCY, (r) => upsertRow(r, query.keyword, query.category, query.subCategory));
    await prisma.etsyKeywordQuery.updateMany({ where, data: { status: "done", searchedAt: now, error } });
  } else if (counted) {
    // Satır okunamadı: eRank'in yapısı değişmiş olabilir, hakkı sonsuza dek harcama
    state = "error";
    error = note ?? "eRank cevabından satır okunamadı";
    const failed = query.attempts >= MAX_ATTEMPTS;
    await prisma.etsyKeywordQuery.updateMany({ where, data: { status: failed ? "failed" : "pending", error, ...(failed ? { searchedAt: now } : {}) } });
    await prisma.scannerAgent.update({ where: { id: agent.id }, data: { lastError: error } });
  } else {
    // Giriş / doğrulama / hak: kelimenin suçu yok, deneme sayılmaz
    await releaseAgentKeywords(agent.id);
    if (result.state === "login") await prisma.scannerAgent.update({ where: { id: agent.id }, data: { lastError: LOGIN_ERROR } });
    if (result.state === "blocked") await reportCaptcha(agent);
  }
  return { state, rows: rows.length, good: rows.filter(isGoodKeyword).length };
}

/** Yazı istemine verilecek iyi kelimeler. Hata üretimi durdurmaz. */
export async function goodKeywords(category: string, subCategory: string): Promise<string[]> {
  try {
    const rows = await prisma.etsyKeyword.findMany({
      where: { category, subCategory, good: true },
      orderBy: { avgSearches: "desc" },
      take: PROMPT_KEYWORDS,
      select: { keyword: true },
    });
    return rows.map((r) => r.keyword);
  } catch (e) {
    console.warn("[etsy/erank] kelime okunamadı:", e instanceof Error ? e.message : String(e));
    return [];
  }
}
