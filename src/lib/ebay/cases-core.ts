// eBay talepleri (Cases sayfası) — SAF yardımcılar: ayrıştırma, bildirim kararı, geri sayım, bağlantı.
// Ağ/DB yok → vitest ile doğrulanır. Kaynaklar (eBay Post-Order API v2):
//   GET /post-order/v2/inquiry/search?inquiry_status=OPEN        → members[].inquiryId, inquiryStatusEnum, respondByDate.value
//   GET /post-order/v2/return/search?return_state=ALL_OPEN       → members[].returnId, state, sellerResponseDue.respondByDate.value
//   GET /post-order/v2/casemanagement/search?case_status_filter=OPEN → members[].caseId, caseStatusEnum, respondByDate.value
// Alıcı adresi/telefonu ASLA okunmaz/saklanmaz; yalnız kullanıcı adı.
import { z } from "zod";

export type CaseKind = "inquiry" | "return" | "case";

export const CASE_KIND_LABEL: Record<CaseKind, string> = {
  inquiry: "Ürün gelmedi",
  return: "İade talebi",
  case: "eBay vakası",
};

const HOUR_MS = 60 * 60 * 1000;
export const URGENT_WINDOW_MS = 24 * HOUR_MS;
/** Bir senkronda tek tek Telegram atılacak en fazla yeni talep (gerisi özet). */
export const MAX_INDIVIDUAL_NOTIFICATIONS = 5;

/** Veritabanına yazılacak normalize satır. */
export interface ParsedCase {
  kind: CaseKind;
  externalId: string;
  itemId: string | null;
  orderId: string | null;
  buyer: string | null;
  status: string | null;
  /** Yalnız SATICIDAN aksiyon bekleniyorsa dolu (alıcıyı bekleyen vakada null). */
  respondBy: Date | null;
  amount: number | null;
  currency: string | null;
  openedAt: Date | null;
}

const Id = z.union([z.string(), z.number()]).transform(String);
const Dt = z.object({ value: z.string().nullish() }).nullish();
const Money = z.object({ value: z.union([z.string(), z.number()]).nullish(), currency: z.string().nullish() }).nullish();

function toDate(v: string | null | undefined): Date | null {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

function toAmount(m: z.infer<typeof Money>): { amount: number | null; currency: string | null } {
  if (!m || m.value == null) return { amount: null, currency: m?.currency ?? null };
  const n = typeof m.value === "number" ? m.value : parseFloat(m.value);
  return { amount: Number.isFinite(n) ? n : null, currency: m.currency ?? null };
}

// ─── INR inquiry ────────────────────────────────────────────────────────────
const InquiryMember = z.object({
  inquiryId: Id,
  itemId: Id.nullish(),
  buyer: z.string().nullish(),
  inquiryStatusEnum: z.string().nullish(),
  creationDate: Dt,
  respondByDate: Dt,
  claimAmount: Money,
});
const InquiryResponse = z.object({ members: z.array(InquiryMember).nullish() });

export function parseInquiryMembers(json: unknown): ParsedCase[] {
  const parsed = InquiryResponse.parse(json ?? {});
  return (parsed.members ?? []).map((m) => {
    const sellerTurn = m.inquiryStatusEnum === "WAITING_SELLER_RESPONSE";
    const { amount, currency } = toAmount(m.claimAmount);
    return {
      kind: "inquiry",
      externalId: m.inquiryId,
      itemId: m.itemId ?? null,
      orderId: null,
      buyer: m.buyer ?? null,
      status: m.inquiryStatusEnum ?? null,
      respondBy: sellerTurn ? toDate(m.respondByDate?.value) : null,
      amount,
      currency,
      openedAt: toDate(m.creationDate?.value),
    };
  });
}

// ─── İade talebi ────────────────────────────────────────────────────────────
const ReturnMember = z.object({
  returnId: Id,
  orderId: Id.nullish(),
  buyerLoginName: z.string().nullish(),
  state: z.string().nullish(),
  status: z.string().nullish(),
  creationInfo: z
    .object({
      creationDate: Dt,
      item: z.object({ itemId: Id.nullish() }).nullish(),
    })
    .nullish(),
  sellerResponseDue: z.object({ respondByDate: Dt }).nullish(),
  sellerTotalRefund: z.object({ estimatedRefundAmount: Money }).nullish(),
});
const ReturnResponse = z.object({ members: z.array(ReturnMember).nullish() });

export function parseReturnMembers(json: unknown): ParsedCase[] {
  const parsed = ReturnResponse.parse(json ?? {});
  return (parsed.members ?? []).map((m) => {
    const { amount, currency } = toAmount(m.sellerTotalRefund?.estimatedRefundAmount);
    return {
      kind: "return",
      externalId: m.returnId,
      itemId: m.creationInfo?.item?.itemId ?? null,
      orderId: m.orderId ?? null,
      buyer: m.buyerLoginName ?? null,
      status: m.state ?? m.status ?? null,
      // sellerResponseDue yalnız satıcıdan aksiyon bekleniyorsa döner (eBay belgesi)
      respondBy: toDate(m.sellerResponseDue?.respondByDate?.value),
      amount,
      currency,
      openedAt: toDate(m.creationInfo?.creationDate?.value),
    };
  });
}

// ─── Escalated eBay vakası (casemanagement) ─────────────────────────────────
const CaseMember = z.object({
  caseId: Id,
  itemId: Id.nullish(),
  buyer: z.string().nullish(),
  caseStatusEnum: z.string().nullish(),
  creationDate: Dt,
  respondByDate: Dt,
  claimAmount: Money,
});
const CaseResponse = z.object({ members: z.array(CaseMember).nullish() });

export function parseCaseMembers(json: unknown): ParsedCase[] {
  const parsed = CaseResponse.parse(json ?? {});
  return (parsed.members ?? []).map((m) => {
    const { amount, currency } = toAmount(m.claimAmount);
    return {
      kind: "case",
      externalId: m.caseId,
      itemId: m.itemId ?? null,
      orderId: null,
      buyer: m.buyer ?? null,
      status: m.caseStatusEnum ?? null,
      // Vaka özetinde "sıradaki aksiyon" tarihi var; yalnız OPEN iken satıcıdan beklenir sayılır
      respondBy: m.caseStatusEnum === "OPEN" ? toDate(m.respondByDate?.value) : null,
      amount,
      currency,
      openedAt: toDate(m.creationDate?.value),
    };
  });
}

// ─── Bildirim kararı ────────────────────────────────────────────────────────
export type NotifyDecision = "none" | "new" | "reminder";

/**
 * notifiedAt tek alan: ilk bildirim (yeni) ve 24 saat kala hatırlatma aynı alanı kullanır.
 *  - notifiedAt yok → "new"
 *  - 24 saatlik pencere başladı, süre dolmadı ve son bildirim pencereden ÖNCE gitti → "reminder"
 *    (hatırlatma gidince notifiedAt=şimdi olur → ikinci hatırlatma yok)
 */
export function decideNotification(
  c: { notifiedAt: Date | null; respondBy: Date | null; isOpen: boolean },
  now: Date
): NotifyDecision {
  if (!c.isOpen) return "none";
  if (!c.notifiedAt) return "new";
  if (c.respondBy) {
    const windowStart = c.respondBy.getTime() - URGENT_WINDOW_MS;
    if (now.getTime() >= windowStart && now.getTime() < c.respondBy.getTime() && c.notifiedAt.getTime() < windowStart) {
      return "reminder";
    }
  }
  return "none";
}

export interface NotifyCandidate {
  key: string; // kind:externalId
  decision: Exclude<NotifyDecision, "none">;
}

export interface NotifyPlan {
  /** Tek tek mesaj atılacaklar (en fazla MAX_INDIVIDUAL_NOTIFICATIONS). */
  individual: NotifyCandidate[];
  /** Tek mesajda özetlenecek (limit aşımı veya ilk senkron) — notifiedAt yine işaretlenir. */
  summarized: NotifyCandidate[];
}

/** İlk senkronda (mağazanın hiç taraması yok) mevcut talepler tek özet olur; sonrakilerde limit uygulanır. */
export function planNotifications(candidates: NotifyCandidate[], firstSync: boolean): NotifyPlan {
  if (firstSync) return { individual: [], summarized: candidates };
  // Hatırlatmalar önce (acil), sonra yeni talepler
  const sorted = [...candidates].sort((a, b) => (a.decision === b.decision ? 0 : a.decision === "reminder" ? -1 : 1));
  return {
    individual: sorted.slice(0, MAX_INDIVIDUAL_NOTIFICATIONS),
    summarized: sorted.slice(MAX_INDIVIDUAL_NOTIFICATIONS),
  };
}

// ─── Geri sayım (UI + Telegram) ─────────────────────────────────────────────
export interface Countdown {
  expired: boolean;
  urgent: boolean; // 24 saatten az
  label: string;
}

export function countdownTo(respondBy: Date | null, now: Date): Countdown | null {
  if (!respondBy) return null;
  const ms = respondBy.getTime() - now.getTime();
  if (ms <= 0) return { expired: true, urgent: true, label: "Süre doldu" };
  const hours = Math.floor(ms / HOUR_MS);
  const days = Math.floor(hours / 24);
  const label = days >= 1 ? `${days} gün ${hours % 24} saat` : hours >= 1 ? `${hours} saat ${Math.floor((ms % HOUR_MS) / 60000)} dk` : `${Math.max(1, Math.floor(ms / 60000))} dk`;
  return { expired: false, urgent: ms < URGENT_WINDOW_MS, label };
}

// ─── Bağlantı + metin ───────────────────────────────────────────────────────
const TLD_BY_MARKET: Record<string, string> = {
  EBAY_US: "com",
  EBAY_GB: "co.uk",
  EBAY_DE: "de",
  EBAY_AU: "com.au",
};

/** "eBay'de aç" bağlantısı. Resolution Center (inquiry/vaka) ve Seller Hub iadeler (return). */
export function ebayCaseUrl(kind: CaseKind, marketplace: string): string {
  const tld = TLD_BY_MARKET[marketplace] ?? "com";
  return kind === "return" ? `https://www.ebay.${tld}/sh/ord/returns` : `https://resolutioncenter.ebay.${tld}/`;
}

export function caseTelegramText(
  store: string,
  c: { kind: CaseKind; externalId: string; itemId: string | null; buyer: string | null; respondBy: Date | null },
  decision: "new" | "reminder",
  now: Date
): string {
  const cd = countdownTo(c.respondBy, now);
  const head =
    decision === "reminder"
      ? `⏰ eBay (${store}) — ${CASE_KIND_LABEL[c.kind]} için SÜRE DOLMAK ÜZERE`
      : `🆕 eBay (${store}) — yeni ${CASE_KIND_LABEL[c.kind].toLowerCase()}`;
  return [
    head,
    `Talep: #${c.externalId} · Ürün: ${c.itemId ?? "?"}`,
    `Alıcı: ${c.buyer ?? "?"}`,
    ...(cd ? [`Kalan süre: ${cd.label}`] : []),
    "Süre dolarsa kararı eBay verir ve parayı mağazadan iade eder. Panel → Talepler.",
  ].join("\n");
}

export function casesSummaryText(store: string, count: number): string {
  return `📋 eBay (${store}) — ${count} açık talep var. Detay: Panel → Talepler (Cases). Süresi dolan talepte karar eBay'e geçer.`;
}

/** Eşzamanlı yazımda eski kayıtları kapatmak için: bu çalışmada GÖRÜLMEYEN açık talep anahtarları. */
export function findClosedKeys(openInDb: string[], seenKeys: Set<string>): string[] {
  return openInDb.filter((k) => !seenKeys.has(k));
}

export const caseKey = (kind: string, externalId: string): string => `${kind}:${externalId}`;
