// eBay Post-Order API — "ürün gelmedi" (INR) vakaları.
// Kimlik: OAuth kullanıcı anahtarı "IAF " önekiyle (eBay belgesi: Post-Order / Making a Call).
import { z } from "zod";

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
