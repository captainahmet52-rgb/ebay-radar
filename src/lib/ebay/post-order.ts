// eBay Post-Order API — "ürün gelmedi" (INR) vakaları.
// Kimlik: OAuth kullanıcı anahtarı "IAF " önekiyle (eBay belgesi: Post-Order / Making a Call).
import { z } from "zod";
import { parseInquiryMembers, parseReturnMembers, parseCaseMembers, type ParsedCase } from "@/lib/ebay/cases-core";

const TIMEOUT_MS = 20_000;

function baseUrl(): string {
  return process.env.EBAY_SANDBOX === "true" ? "https://api.sandbox.ebay.com" : "https://api.ebay.com";
}

function headers(marketplace: string, accessToken: string): Record<string, string> {
  return {
    Authorization: `IAF ${accessToken}`,
    "X-EBAY-C-MARKETPLACE-ID": marketplace,
    "Content-Type": "application/json",
    Accept: "application/json",
  };
}

const InquirySummary = z.object({
  inquiryId: z.union([z.string(), z.number()]).transform(String),
  itemId: z.union([z.string(), z.number()]).transform(String).nullish(),
  buyer: z.string().nullish(),
  inquiryStatusEnum: z.string().nullish(),
  creationDate: z.object({ value: z.string().nullish() }).nullish(),
});
const SearchResponse = z.object({ members: z.array(InquirySummary).nullish() });

export interface InrInquiry {
  inquiryId: string;
  itemId: string | null;
  buyer: string | null;
  status: string | null;
  createdAt: string | null;
}

/** Satıcının cevabını bekleyen INR vakaları. */
export async function searchInquiriesAwaitingSeller(marketplace: string, accessToken: string): Promise<InrInquiry[]> {
  const url = `${baseUrl()}/post-order/v2/inquiry/search?inquiry_status=WAITING_SELLER_RESPONSE&limit=50`;
  const res = await fetch(url, { headers: headers(marketplace, accessToken), signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (res.status === 204) return [];
  if (!res.ok) throw new Error(`Post-Order inquiry/search HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const parsed = SearchResponse.parse(await res.json());
  return (parsed.members ?? []).map((m) => ({
    inquiryId: m.inquiryId,
    itemId: m.itemId ?? null,
    buyer: m.buyer ?? null,
    status: m.inquiryStatusEnum ?? null,
    createdAt: m.creationDate?.value ?? null,
  }));
}

/** INR vakasına satıcı mesajı yazar (yalnız metin; görsel eklenemiyor). */
export async function sendInquiryMessage(
  marketplace: string,
  accessToken: string,
  inquiryId: string,
  content: string
): Promise<void> {
  const url = `${baseUrl()}/post-order/v2/inquiry/${encodeURIComponent(inquiryId)}/send_message`;
  const res = await fetch(url, {
    method: "POST",
    headers: headers(marketplace, accessToken),
    body: JSON.stringify({ message: { content } }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Post-Order send_message HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

// ─── Cases sayfası: açık talepler (inquiry + iade + eBay vakası) ────────────────
// Kaynak: eBay Post-Order API v2 belgeleri (inquiry/search, return/search, casemanagement/search).
// limit en çok 200; offset ile sayfalanır. Alıcı adresi/telefonu bu yanıtlarda zaten yok.
const SEARCH_PAGE_LIMIT = 200;
const SEARCH_MAX_PAGES = 5; // mağaza başına tür başına en fazla 1000 açık talep

async function getSearchPage(
  marketplace: string,
  accessToken: string,
  path: string,
  query: Record<string, string>
): Promise<unknown | null> {
  const qs = new URLSearchParams(query).toString();
  const res = await fetch(`${baseUrl()}${path}?${qs}`, {
    headers: headers(marketplace, accessToken),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (res.status === 204) return null;
  if (!res.ok) throw new Error(`Post-Order ${path} HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

async function searchAllPages(
  marketplace: string,
  accessToken: string,
  path: string,
  query: Record<string, string>,
  parse: (json: unknown) => ParsedCase[]
): Promise<ParsedCase[]> {
  const out: ParsedCase[] = [];
  for (let page = 0; page < SEARCH_MAX_PAGES; page++) {
    const json = await getSearchPage(marketplace, accessToken, path, {
      ...query,
      limit: String(SEARCH_PAGE_LIMIT),
      offset: String(page * SEARCH_PAGE_LIMIT),
    });
    if (!json) break;
    const rows = parse(json);
    out.push(...rows);
    if (rows.length < SEARCH_PAGE_LIMIT) break;
  }
  return out;
}

/** Açık "ürün gelmedi" vakaları (inquiry_status=OPEN: satıcı + alıcı sırası dahil). */
export function searchOpenInquiries(marketplace: string, accessToken: string): Promise<ParsedCase[]> {
  return searchAllPages(marketplace, accessToken, "/post-order/v2/inquiry/search", { inquiry_status: "OPEN" }, parseInquiryMembers);
}

/** Açık iade talepleri (return_state=ALL_OPEN). */
export function searchOpenReturns(marketplace: string, accessToken: string): Promise<ParsedCase[]> {
  return searchAllPages(marketplace, accessToken, "/post-order/v2/return/search", { return_state: "ALL_OPEN" }, parseReturnMembers);
}

/** eBay'e taşınmış (escalated) açık vakalar (case_status_filter=OPEN). */
export function searchOpenCases(marketplace: string, accessToken: string): Promise<ParsedCase[]> {
  return searchAllPages(marketplace, accessToken, "/post-order/v2/casemanagement/search", { case_status_filter: "OPEN" }, parseCaseMembers);
}
