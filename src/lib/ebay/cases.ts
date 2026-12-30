// eBay talepleri (Cases) — mağaza başına senkron: inquiry + iade + eBay vakası → EbayCase.
//
// Her 30 dk (worker/jobs/ebay-cases.ts). Bir tür (ör. casemanagement) hata verirse O TÜRÜN
// kayıtları kapatılmaz (yanlış "kapandı" önlenir); diğer türler normal işlenir.
// Alıcı adresi/telefonu saklanmaz — yalnız kullanıcı adı. Salt okunur: otomatik cevap YOK
// (INR için otomatik teslim fotoğrafı akışı src/lib/delivery-photo/inquiries.ts'te ayrıca sürer).
import { prisma } from "@/lib/prisma";
import { storeName } from "@/lib/store-name";
import { getValidToken } from "@/lib/ebay/oauth";
import { searchOpenInquiries, searchOpenReturns, searchOpenCases } from "@/lib/ebay/post-order";
import { sendTelegram, isTelegramConfigured } from "@/lib/telegram";
import { DB_CHUNK, DB_CONCURRENCY, chunk, runBatched } from "@/lib/batch";
import {
  caseKey,
  caseTelegramText,
  casesSummaryText,
  decideNotification,
  findClosedKeys,
  planNotifications,
  type CaseKind,
  type NotifyCandidate,
  type ParsedCase,
} from "@/lib/ebay/cases-core";

export interface CasesSyncSummary {
  found: number;
  created: number;
  closed: number;
  notified: number;
  errors: string[];
}

const FETCHERS: Array<{ kind: CaseKind; fetch: (marketplace: string, token: string) => Promise<ParsedCase[]> }> = [
  { kind: "inquiry", fetch: searchOpenInquiries },
  { kind: "return", fetch: searchOpenReturns },
  { kind: "case", fetch: searchOpenCases },
];

interface ExistingRow {
  id: string;
  kind: string;
  externalId: string;
  status: string | null;
  respondBy: Date | null;
  amount: number | null;
  notifiedAt: Date | null;
  closedAt: Date | null;
}

const sameTime = (a: Date | null, b: Date | null) => (a?.getTime() ?? null) === (b?.getTime() ?? null);

function needsUpdate(old: ExistingRow, row: ParsedCase): boolean {
  return old.closedAt !== null || old.status !== row.status || !sameTime(old.respondBy, row.respondBy) || old.amount !== row.amount;
}

async function loadExisting(ebayAccountId: string, kind: CaseKind, ids: string[]): Promise<ExistingRow[]> {
  const parts = await runBatched(chunk(ids, DB_CHUNK), 4, (part) =>
    prisma.ebayCase.findMany({
      where: { ebayAccountId, kind, externalId: { in: part } },
      select: { id: true, kind: true, externalId: true, status: true, respondBy: true, amount: true, notifiedAt: true, closedAt: true },
    })
  );
  return parts.flat();
}

/** Bir türün satırlarını yazar (yeniler createMany, değişenler update); mevcut kayıt haritasını döndürür. */
async function upsertKind(
  ebayAccountId: string,
  kind: CaseKind,
  rows: ParsedCase[]
): Promise<{ created: number; existing: Map<string, ExistingRow> }> {
  const existingRows = await loadExisting(ebayAccountId, kind, rows.map((r) => r.externalId));
  const existing = new Map(existingRows.map((e) => [e.externalId, e]));

  const fresh = rows.filter((r) => !existing.has(r.externalId));
  for (const part of chunk(fresh, DB_CHUNK)) {
    await prisma.ebayCase.createMany({
      data: part.map((r) => ({
        ebayAccountId,
        kind: r.kind,
        externalId: r.externalId,
        itemId: r.itemId,
        orderId: r.orderId,
        buyer: r.buyer,
        status: r.status,
        respondBy: r.respondBy,
        amount: r.amount,
        currency: r.currency,
        openedAt: r.openedAt,
      })),
      skipDuplicates: true,
    });
  }

  const changed = rows.filter((r) => {
    const old = existing.get(r.externalId);
    return old ? needsUpdate(old, r) : false;
  });
  await runBatched(changed, DB_CONCURRENCY, (r) =>
    prisma.ebayCase.update({
      where: { id: (existing.get(r.externalId) as ExistingRow).id },
      data: { status: r.status, respondBy: r.respondBy, amount: r.amount, currency: r.currency, closedAt: null },
    })
  );
  return { created: fresh.length, existing };
}

/** Bu çalışmada görülmeyen açık kayıtları kapatır (yalnız başarıyla çekilen türler için). */
async function closeMissing(ebayAccountId: string, kind: CaseKind, seen: Set<string>, now: Date): Promise<number> {
  let closed = 0;
  let cursor: string | undefined;
  for (;;) {
    const open = await prisma.ebayCase.findMany({
      where: { ebayAccountId, kind, closedAt: null },
      select: { id: true, kind: true, externalId: true },
      orderBy: { id: "asc" },
      take: DB_CHUNK,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    if (open.length === 0) break;
    cursor = open[open.length - 1].id;
    const missingKeys = new Set(findClosedKeys(open.map((o) => caseKey(o.kind, o.externalId)), seen));
    const ids = open.filter((o) => missingKeys.has(caseKey(o.kind, o.externalId))).map((o) => o.id);
    if (ids.length) {
      const r = await prisma.ebayCase.updateMany({ where: { id: { in: ids } }, data: { closedAt: now } });
      closed += r.count;
    }
    if (open.length < DB_CHUNK) break;
  }
  return closed;
}

async function notify(
  account: { userId: string; ebayUserId: string; ebayUsername?: string | null },
  rows: ParsedCase[],
  existingByKey: Map<string, ExistingRow>,
  ebayAccountId: string,
  firstSync: boolean,
  now: Date
): Promise<number> {
  const candidates: NotifyCandidate[] = [];
  for (const r of rows) {
    const key = caseKey(r.kind, r.externalId);
    const old = existingByKey.get(key);
    const decision = decideNotification({ notifiedAt: old?.notifiedAt ?? null, respondBy: r.respondBy, isOpen: true }, now);
    if (decision !== "none") candidates.push({ key, decision });
  }
  if (candidates.length === 0) return 0;

  const rowByKey = new Map(rows.map((r) => [caseKey(r.kind, r.externalId), r]));
  const user = await prisma.user.findUnique({ where: { id: account.userId }, select: { telegramChatId: true } });
  const chatId = user?.telegramChatId ?? null;
  const linked = isTelegramConfigured() && Boolean(chatId);
  const markKeys: string[] = [];
  let sent = 0;

  if (!linked) {
    // Telegram yok: işaretle (sonradan bağlayan kullanıcıya eski talepler yağmasın)
    markKeys.push(...candidates.map((c) => c.key));
  } else {
    const plan = planNotifications(candidates, firstSync);
    for (const c of plan.individual) {
      const r = rowByKey.get(c.key);
      if (!r) continue;
      const ok = await sendTelegram(chatId as string, caseTelegramText(storeName(account), r, c.decision, now));
      if (ok) {
        markKeys.push(c.key);
        sent++;
      }
    }
    if (plan.summarized.length) {
      const ok = await sendTelegram(chatId as string, casesSummaryText(storeName(account), plan.summarized.length));
      if (ok) {
        markKeys.push(...plan.summarized.map((c) => c.key));
        sent++;
      }
    }
  }

  for (const part of chunk(markKeys, DB_CHUNK)) {
    const pairs = part.map((k) => {
      const [kind, ...rest] = k.split(":");
      return { kind, externalId: rest.join(":") };
    });
    await prisma.ebayCase.updateMany({
      where: { ebayAccountId, OR: pairs },
      data: { notifiedAt: now },
    });
  }
  return sent;
}

/** Tek mağaza: talepleri çek → yaz → kapananları işaretle → bildir. Tüm türler başarısızsa fırlatır. */
export async function syncAccountCases(ebayAccountId: string): Promise<CasesSyncSummary> {
  const summary: CasesSyncSummary = { found: 0, created: 0, closed: 0, notified: 0, errors: [] };
  const account = await prisma.ebayAccount.findUnique({
    where: { id: ebayAccountId },
    select: { id: true, userId: true, ebayUserId: true, ebayUsername: true, marketplace: true, casesSyncedAt: true },
  });
  if (!account) return summary;

  const token = await getValidToken(ebayAccountId);
  const now = new Date();
  const firstSync = account.casesSyncedAt === null;
  const succeeded: Array<{ kind: CaseKind; rows: ParsedCase[] }> = [];

  for (const f of FETCHERS) {
    try {
      succeeded.push({ kind: f.kind, rows: await f.fetch(account.marketplace, token) });
    } catch (err) {
      summary.errors.push(`${f.kind}: ${(err instanceof Error ? err.message : String(err)).slice(0, 200)}`);
    }
  }
  if (succeeded.length === 0) throw new Error(`Talepler alınamadı — ${summary.errors.join(" | ")}`);

  const allRows: ParsedCase[] = [];
  const existingByKey = new Map<string, ExistingRow>();
  for (const { kind, rows } of succeeded) {
    summary.found += rows.length;
    const { created, existing } = await upsertKind(ebayAccountId, kind, rows);
    summary.created += created;
    for (const [id, row] of existing) existingByKey.set(caseKey(kind, id), row);
    summary.closed += await closeMissing(ebayAccountId, kind, new Set(rows.map((r) => caseKey(r.kind, r.externalId))), now);
    allRows.push(...rows);
  }

  // Yalnız satıcıdan aksiyon bekleyen/yeni açık talepler için bildirim kararı verilir
  try {
    summary.notified = await notify(account, allRows, existingByKey, ebayAccountId, firstSync, now);
  } catch (err) {
    summary.errors.push(`bildirim: ${(err instanceof Error ? err.message : String(err)).slice(0, 200)}`);
  }

  await prisma.ebayAccount.update({ where: { id: ebayAccountId }, data: { casesSyncedAt: now } });
  return summary;
}

export const CASES_SYNC_CONCURRENCY = 5;
const ACCOUNT_PAGE = 200;

/** Tüm aktif mağazalar: cursor sayfalama + eşzamanlılık 5; bir mağazanın hatası diğerlerini durdurmaz. */
export async function syncAllCases(): Promise<{ total: number; ok: number; failed: number; notified: number; logs: string[] }> {
  const result = { total: 0, ok: 0, failed: 0, notified: 0, logs: [] as string[] };
  let cursor: string | undefined;
  for (;;) {
    const accounts = await prisma.ebayAccount.findMany({
      where: { isActive: true },
      select: { id: true, ebayUserId: true, ebayUsername: true },
      orderBy: { id: "asc" },
      take: ACCOUNT_PAGE,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    if (accounts.length === 0) break;
    cursor = accounts[accounts.length - 1].id;
    result.total += accounts.length;

    await runBatched(accounts, CASES_SYNC_CONCURRENCY, async (acc) => {
      try {
        const s = await syncAccountCases(acc.id);
        result.ok++;
        result.notified += s.notified;
        if (s.errors.length) result.logs.push(`${storeName(acc)}: ${s.errors.join(" | ")}`);
      } catch (err) {
        result.failed++;
        result.logs.push(`${storeName(acc)}: ${(err instanceof Error ? err.message : String(err)).slice(0, 200)}`);
      }
    });
    if (accounts.length < ACCOUNT_PAGE) break;
  }
  return result;
}
