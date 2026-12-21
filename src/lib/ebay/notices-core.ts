// eBay'in kendi mesajları (kısıtlama / limit / politika) — SAF yardımcılar: sınıflama + uyarı metinleri.
// Ağ/DB yok; ayrı dosya olduğu için testi kolay. Akış: src/lib/ebay/notices.ts
import { sanitizeAlertText } from "@/lib/ops/alert-text";

export const NOTICE_KINDS = ["restriction", "limit", "policy", "other"] as const;
export type NoticeKind = (typeof NOTICE_KINDS)[number];
/** Bu türler sahibe + müşteriye uyarı olarak gider; "other" (bülten, bilgi) yalnız saklanır. */
export const ALERT_KINDS: readonly NoticeKind[] = ["restriction", "limit", "policy"];

const KIND_TR: Record<NoticeKind, string> = {
  restriction: "kısıtlama",
  limit: "satış limiti",
  policy: "politika",
  other: "bilgi",
};

// Öncelik: kısıtlama > limit > politika (en ağır olan kazanır).
// KONU (kısa, eBay'in kendi başlığı): geniş anahtar kelimeler. GÖVDE: bülten altbilgileri ("privacy policy",
// "restrictions apply", "account protection") yanlış alarm vermesin diye yalnız kullanıcının KENDİ hesabı/ilanları
// hakkındaki güçlü ifadeler. Gerçek vakalardan (2026-12 donma mesajı) türetildi. EN + DE.
const SUBJECT_RESTRICTION_RE = /\b(restrict\w*|suspen\w+|account hold|blocked|einschränk\w*|gesperrt|sperrung|25019)\b/i;
const SUBJECT_LIMIT_RE = /\b(selling limits?|monthly limits?|limit(ed)? (on )?(the )?(number|amount|quantity)|verkaufslimit\w*|angebotslimit\w*)\b/i;
const SUBJECT_POLICY_RE = /\b(polic(y|ies)|violation|prohibited|removed your listing|ended your listing|vero|intellectual property|richtlinie\w*|verstoß|verstoss)\b/i;

const BODY_RESTRICTION_RE = new RegExp(
  [
    "payouts? (are|is|have been|has been) on hold",
    "unusual selling activity",
    "(can't|cannot|can not) currently (create|list|revise|sell)",
    "listings? (have|has) (temporarily )?been hidden",
    "selling privileges",
    "account (has been|have been|is|was) (temporarily )?(restricted|suspended)",
    "25019",
    "ihr konto (wurde|ist) (vorübergehend )?(eingeschränkt|gesperrt)",
    "(verkaufsrechte|verkaufsprivilegien)",
  ].join("|"),
  "i"
);
const BODY_LIMIT_RE = new RegExp(
  [
    "(reached|exceeded|hit) (your|the) (monthly )?selling limits?",
    "your (monthly )?selling limits? (has|have|is|was)",
    "selling limit (has been|is|was)",
    "ihr (monatliches )?(verkaufs|angebots)limit",
    "(verkaufs|angebots)limit\\w* (wurde |ist |wurden )?(erreicht|überschritten)",
  ].join("|"),
  "i"
);
const BODY_POLICY_RE = new RegExp(
  [
    "we(?:'ve| have)? (removed|ended) your listings?",
    "your listings? (was|were|has been|have been) (removed|ended)",
    "violat(es|ed|ion of) (our|ebay)\\b[^.]{0,40}polic",
    "verstößt gegen",
    "verstoß gegen (unsere )?richtlinie",
  ].join("|"),
  "i"
);

/** Konu + gövdeye göre tür; eşleşme yoksa "other" (saf). Tipografik kesme işareti (’) normalize edilir. */
export function classifyNotice(subject: string | null | undefined, body: string | null | undefined): NoticeKind {
  const subj = (subject ?? "").replace(/[\u2018\u2019\u02bc`]/g, "'");
  const text = (body ?? "").replace(/[\u2018\u2019\u02bc`]/g, "'");
  if (SUBJECT_RESTRICTION_RE.test(subj) || BODY_RESTRICTION_RE.test(text)) return "restriction";
  if (SUBJECT_LIMIT_RE.test(subj) || BODY_LIMIT_RE.test(text)) return "limit";
  if (SUBJECT_POLICY_RE.test(subj) || BODY_POLICY_RE.test(text)) return "policy";
  return "other";
}

const SUBJECT_MAX = 120;
const OWNER_BODY_MAX = 200;
const CUSTOMER_BODY_MAX = 700;

/** Sahibe (ekip botu) giden uyarı metni. */
export function ownerNoticeText(store: string, kind: NoticeKind, subject: string | null, body: string): string {
  const subj = sanitizeAlertText(subject ?? "(konu yok)", SUBJECT_MAX);
  const excerpt = sanitizeAlertText(body, OWNER_BODY_MAX);
  return `${store}: eBay'den ${KIND_TR[kind]} mesajı geldi — "${subj}". ${excerpt}`.trim();
}

/** Müşteriye (müşteri botu) giden uyarı metni. Yalnız kendi mağazasının eBay mesajı; başka alıcı verisi yok. */
export function customerNoticeText(store: string, kind: NoticeKind, subject: string | null, body: string): string {
  const subj = sanitizeAlertText(subject ?? "(konu yok)", SUBJECT_MAX);
  const excerpt = sanitizeAlertText(body, CUSTOMER_BODY_MAX);
  return [
    `⚠️ eBay (${store}) — eBay'den ${KIND_TR[kind]} mesajı geldi`,
    `Konu: ${subj}`,
    excerpt,
    "Tamamı: panel > Mesajlar > eBay'den gelen uyarılar.",
  ].join("\n");
}
