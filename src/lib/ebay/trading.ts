// eBay Trading API (XML) HTTP istemcisi — mevcut ilanları çekmek için.
//
// NEDEN gerekli: REST Inventory API yalnız bizim oluşturduğumuz inventory item'ları
// görür. Satıcının başka araçla/elle açtığı MEVCUT ilanlar (legacy) orada görünmez.
// Trading API GetMyeBaySelling > ActiveList ise satıcının yayında olan TÜM ilanlarını
// (ItemID, SKU, başlık, fiyat, adet) döndürür — import'un kilidini açan parça budur.
//
// Auth: OAuth kullanıcı access token'ı X-EBAY-API-IAF-TOKEN header'ı ile gönderilir
// (legacy Auth'n'Auth gerekmez). Token getValidToken'dan gelir, ASLA loglanmaz.
//
// Ayrıştırma trading-parser.ts'te (saf, test edilebilir). Bu dosya yalnız ağ + XML
// istek gövdesi üretimini yapar.

import {
  parseGetMyeBaySellingResponse,
  parseShippingServiceDetails,
  parseTradingAck,
  parseMemberMessages,
  parseEbayNoticeHeaders,
  parseMyMessageBodies,
  parseGetUserResponse,
  parseSellingSummary,
  parseGetItemEnded,
  xmlEscape,
  type ParsedListingsPage,
  type ParsedMemberMessage,
  type ParsedMyMessageHeader,
  type ParsedMyMessage,
  type TradingAck,
  type ParsedShippingService,
  type ParsedUserInfo,
} from "@/lib/ebay/trading-parser";

const COMPATIBILITY_LEVEL = "1193";
const MAX_RETRIES = 3;

function getApiUrl(): string {
  return process.env.EBAY_SANDBOX === "true"
    ? "https://api.sandbox.ebay.com/ws/api.dll"
    : "https://api.ebay.com/ws/api.dll";
}

// eBay marketplace → Trading API SiteID
const SITE_IDS: Record<string, string> = {
  EBAY_US: "0",
  EBAY_GB: "3",
  EBAY_CA: "2",
  EBAY_AU: "15",
  EBAY_DE: "77",
};

export function siteIdForMarketplace(marketplace: string): string {
  return SITE_IDS[marketplace] ?? "0";
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function backoffMs(attempt: number): number {
  return Math.min(1000 * 2 ** attempt + Math.random() * 500, 10000);
}

/**
 * Düşük seviye Trading API çağrısı: header'ları kurar, 429/5xx'te backoff retry yapar,
 * ham XML metnini döndürür. Token/secret ASLA loglanmaz.
 */
async function tradingCall(
  callName: string,
  marketplace: string,
  accessToken: string,
  body: string,
  // false: 5xx'te tekrarlama (yazma eBay'e ulaşmış olabilir); 429 yine denenir
  retryServerErrors = true
): Promise<string> {
  const url = getApiUrl();
  let attempt = 0;
  for (;;) {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "X-EBAY-API-CALL-NAME": callName,
        "X-EBAY-API-SITEID": siteIdForMarketplace(marketplace),
        "X-EBAY-API-COMPATIBILITY-LEVEL": COMPATIBILITY_LEVEL,
        "X-EBAY-API-IAF-TOKEN": accessToken,
        "Content-Type": "text/xml",
      },
      body,
      // Trading API (XML) görselli isteklerde yavaş olabilir — yine de sınırla
      signal: AbortSignal.timeout(60_000),
    });

    if (response.ok) {
      return response.text();
    }

    const status = response.status;
    const retryable = status === 429 || (retryServerErrors && status >= 500);
    if (retryable && attempt < MAX_RETRIES) {
      await sleep(backoffMs(attempt));
      attempt += 1;
      continue;
    }
    throw new Error(`eBay Trading API hatası [${callName}]: ${status} ${response.statusText}`);
  }
}

/** GetMyeBaySelling ActiveList istek gövdesi (XML). Sadece sabit + sayısal alan — injection yok. */
function buildActiveListRequest(pageNumber: number, entriesPerPage: number): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<GetMyeBaySellingRequest xmlns="urn:ebay:apis:eBLBaseComponents">
  <ErrorLanguage>en_US</ErrorLanguage>
  <WarningLevel>High</WarningLevel>
  <ActiveList>
    <Include>true</Include>
    <Pagination>
      <EntriesPerPage>${entriesPerPage}</EntriesPerPage>
      <PageNumber>${pageNumber}</PageNumber>
    </Pagination>
  </ActiveList>
</GetMyeBaySellingRequest>`;
}

export interface FetchActiveListingsOptions {
  accessToken: string;
  marketplace: string; // EBAY_US | EBAY_GB | ...
  pageNumber: number;
  entriesPerPage?: number; // max 200
}

/**
 * Satıcının aktif ilanlarının BİR sayfasını çeker (Trading API GetMyeBaySelling).
 * 429/5xx → backoff retry. Auth hatası (Ack=Failure) → parse sonucu döner, çağıran karar verir.
 */
export async function fetchActiveListingsPage(
  opts: FetchActiveListingsOptions
): Promise<ParsedListingsPage> {
  const { accessToken, marketplace, pageNumber } = opts;
  const entriesPerPage = Math.min(opts.entriesPerPage ?? 200, 200);
  const body = buildActiveListRequest(pageNumber, entriesPerPage);
  const xml = await tradingCall("GetMyeBaySelling", marketplace, accessToken, body);
  return parseGetMyeBaySellingResponse(xml, "ActiveList");
}

/** eBay'in aylık satış limitinden kalan adet/tutar (SellingSummary; ilan listesi istenmez). */
export async function fetchSellingLimitsLeft(marketplace: string, accessToken: string) {
  const body = `<?xml version="1.0" encoding="utf-8"?>
<GetMyeBaySellingRequest xmlns="urn:ebay:apis:eBLBaseComponents">
  <ErrorLanguage>en_US</ErrorLanguage>
  <SellingSummary>
    <Include>true</Include>
  </SellingSummary>
  <ActiveList>
    <Include>false</Include>
  </ActiveList>
</GetMyeBaySellingRequest>`;
  const xml = await tradingCall("GetMyeBaySelling", marketplace, accessToken, body);
  const { ack, errors } = parseTradingAck(xml);
  if (ack === "Failure") throw new Error(`eBay Trading API hatası [GetMyeBaySelling]: ${errors.join("; ")}`);
  return parseSellingSummary(xml);
}

/** Tek ilan eBay'de bitmiş mi (GetItem). Ağ hatası fırlar; çağıran ilana dokunmaz. */
export async function fetchItemEnded(marketplace: string, accessToken: string, itemId: string): Promise<boolean> {
  const body = `<?xml version="1.0" encoding="utf-8"?>
<GetItemRequest xmlns="urn:ebay:apis:eBLBaseComponents">
  <ErrorLanguage>en_US</ErrorLanguage>
  <ItemID>${xmlEscape(itemId)}</ItemID>
  <OutputSelector>Item.SellingStatus.ListingStatus</OutputSelector>
</GetItemRequest>`;
  return parseGetItemEnded(await tradingCall("GetItem", marketplace, accessToken, body));
}

/** ReviseInventoryStatus istek gövdesi — ItemID + adet (+ varsa fiyat). Sadece sayısal alan. */
export function buildReviseInventoryStatusRequest(
  itemId: string,
  qty: number,
  price: number | null
): string {
  // ItemID eBay'den gelir ve SAYISALDIR. Defense-in-depth: sayısal değilse XML'e gömme.
  if (!/^\d+$/.test(itemId)) {
    throw new Error(`Geçersiz eBay ItemID (sayısal değil): ${itemId.slice(0, 40)}`);
  }
  // qty/price sayısal, kullanıcı-girdisi yok → injection yok.
  const startPrice = price !== null && price > 0 ? `\n      <StartPrice>${price.toFixed(2)}</StartPrice>` : "";
  return `<?xml version="1.0" encoding="utf-8"?>
<ReviseInventoryStatusRequest xmlns="urn:ebay:apis:eBLBaseComponents">
  <ErrorLanguage>en_US</ErrorLanguage>
  <WarningLevel>High</WarningLevel>
  <InventoryStatus>
      <ItemID>${itemId}</ItemID>
      <Quantity>${Math.max(0, Math.floor(qty))}</Quantity>${startPrice}
  </InventoryStatus>
</ReviseInventoryStatusRequest>`;
}

export interface ReviseResult {
  ok: boolean;
  ack: string;
  errors: string[];
}

/**
 * ESKİ (legacy) bir eBay ilanının fiyat/stoğunu Trading API ile günceller.
 * Inventory API legacy ilanları yazamaz → bu yol kullanılır.
 * qty 0 → ilan fiilen duraklatılır (oversell koruması). price null → sadece stok güncellenir.
 * Ack Failure/partial-failure → ok=false döner (çağıran retry/işaretleme yapar).
 */
export async function reviseInventoryStatus(
  accessToken: string,
  marketplace: string,
  itemId: string,
  price: number | null,
  qty: number
): Promise<ReviseResult> {
  const body = buildReviseInventoryStatusRequest(itemId, qty, price);
  const xml = await tradingCall("ReviseInventoryStatus", marketplace, accessToken, body);
  const { ack, errors } = parseTradingAck(xml);
  const ok = ack === "Success" || ack === "Warning";
  return { ok, ack, errors };
}

/**
 * Pazarın (SiteID) geçerli kargo servis kodlarını çeker — GeteBayDetails.
 * Kodlar ülkeye göre değişir; politika kurarken doğru kodu seçmek için kullanılır.
 */
export async function fetchShippingServices(
  marketplace: string,
  accessToken: string
): Promise<ParsedShippingService[]> {
  const body = `<?xml version="1.0" encoding="utf-8"?>
<GeteBayDetailsRequest xmlns="urn:ebay:apis:eBLBaseComponents">
  <DetailName>ShippingServiceDetails</DetailName>
</GeteBayDetailsRequest>`;
  const xml = await tradingCall("GeteBayDetails", marketplace, accessToken, body);
  return parseShippingServiceDetails(xml);
}

/** Cevaplanmamış alıcı sorularını çeker (son `since`'ten bu yana). */
export async function getUnansweredQuestions(
  marketplace: string,
  accessToken: string,
  since: Date,
  until: Date = new Date()
): Promise<ParsedMemberMessage[]> {
  const all: ParsedMemberMessage[] = [];
  for (let page = 1; page <= 5; page++) {
    const body = `<?xml version="1.0" encoding="utf-8"?>
<GetMemberMessagesRequest xmlns="urn:ebay:apis:eBLBaseComponents">
  <MailMessageType>AskSellerQuestion</MailMessageType>
  <MessageStatus>Unanswered</MessageStatus>
  <StartCreationTime>${since.toISOString()}</StartCreationTime>
  <EndCreationTime>${until.toISOString()}</EndCreationTime>
  <Pagination><EntriesPerPage>50</EntriesPerPage><PageNumber>${page}</PageNumber></Pagination>
</GetMemberMessagesRequest>`;
    const xml = await tradingCall("GetMemberMessages", marketplace, accessToken, body);
    const { messages, hasMore } = parseMemberMessages(xml);
    all.push(...messages);
    if (!hasMore) break;
  }
  return all;
}

const NOTICE_HEADER_PAGE_SIZE = 100;
const NOTICE_HEADER_MAX_PAGES = 3;
/** eBay GetMyMessages: ReturnMessages çağrısında en fazla 10 MessageID. */
export const NOTICE_BODY_BATCH = 10;

/**
 * Gelen kutusundaki (FolderID 0) mesaj BAŞLIKLARINI çeker, yalnız göndereni "eBay" olanları döner
 * (kısıtlama / limit / politika bildirimleri). Gövde için fetchEbayNoticeBodies kullanılır.
 */
export async function fetchEbayNoticeHeaders(
  marketplace: string,
  accessToken: string,
  since: Date,
  until: Date = new Date()
): Promise<ParsedMyMessageHeader[]> {
  const all: ParsedMyMessageHeader[] = [];
  for (let page = 1; page <= NOTICE_HEADER_MAX_PAGES; page++) {
    const body = `<?xml version="1.0" encoding="utf-8"?>
<GetMyMessagesRequest xmlns="urn:ebay:apis:eBLBaseComponents">
  <DetailLevel>ReturnHeaders</DetailLevel>
  <FolderID>0</FolderID>
  <StartTime>${since.toISOString()}</StartTime>
  <EndTime>${until.toISOString()}</EndTime>
  <Pagination><EntriesPerPage>${NOTICE_HEADER_PAGE_SIZE}</EntriesPerPage><PageNumber>${page}</PageNumber></Pagination>
</GetMyMessagesRequest>`;
    const xml = await tradingCall("GetMyMessages", marketplace, accessToken, body);
    const { headers, totalPages } = parseEbayNoticeHeaders(xml);
    all.push(...headers);
    if (page >= totalPages) break;
  }
  return all;
}

/** Verilen eBay mesajlarının gövdelerini (düz metne çevrilmiş) çeker; 10'arlı gruplar halinde. */
export async function fetchEbayNoticeBodies(
  marketplace: string,
  accessToken: string,
  messageIds: string[]
): Promise<ParsedMyMessage[]> {
  const out: ParsedMyMessage[] = [];
  for (let i = 0; i < messageIds.length; i += NOTICE_BODY_BATCH) {
    const ids = messageIds
      .slice(i, i + NOTICE_BODY_BATCH)
      .map((id) => `<MessageID>${xmlEscape(id)}</MessageID>`)
      .join("");
    const body = `<?xml version="1.0" encoding="utf-8"?>
<GetMyMessagesRequest xmlns="urn:ebay:apis:eBLBaseComponents">
  <DetailLevel>ReturnMessages</DetailLevel>
  <MessageIDs>${ids}</MessageIDs>
</GetMyMessagesRequest>`;
    out.push(...parseMyMessageBodies(await tradingCall("GetMyMessages", marketplace, accessToken, body)));
  }
  return out;
}

/** Alıcı sorusuna eBay mesajıyla cevap verir (AddMemberMessageRTQ). */
export async function replyToQuestion(
  marketplace: string,
  accessToken: string,
  args: {
    itemId: string;
    parentMessageId: string;
    recipientId: string;
    body: string;
    /** eBay'de barınan (EPS) görsel — örn. teslim fotoğrafı */
    media?: { name: string; url: string };
  }
): Promise<TradingAck> {
  const media = args.media
    ? `
    <MessageMedia>
      <MediaName>${xmlEscape(args.media.name)}</MediaName>
      <MediaURL>${xmlEscape(args.media.url)}</MediaURL>
    </MessageMedia>`
    : "";
  const body = `<?xml version="1.0" encoding="utf-8"?>
<AddMemberMessageRTQRequest xmlns="urn:ebay:apis:eBLBaseComponents">
  <ItemID>${xmlEscape(args.itemId)}</ItemID>
  <MemberMessage>
    <Body>${xmlEscape(args.body)}</Body>${media}
    <DisplayToPublic>false</DisplayToPublic>
    <EmailCopyToSender>false</EmailCopyToSender>
    <ParentMessageID>${xmlEscape(args.parentMessageId)}</ParentMessageID>
    <RecipientID>${xmlEscape(args.recipientId)}</RecipientID>
  </MemberMessage>
</AddMemberMessageRTQRequest>`;
  const xml = await tradingCall("AddMemberMessageRTQ", marketplace, accessToken, body);
  return parseTradingAck(xml);
}

/**
 * Sipariş ortağına (alıcıya) yeni eBay mesajı gönderir (AddMemberMessageAAQToPartner).
 * Önceki bir mesaja bağlı değildir — örn. INR vakasında teslim fotoğrafını yollamak için.
 */
export async function sendMessageToPartner(
  marketplace: string,
  accessToken: string,
  args: { itemId: string; recipientId: string; subject: string; body: string; media?: { name: string; url: string } }
): Promise<TradingAck> {
  const media = args.media
    ? `
    <MessageMedia>
      <MediaName>${xmlEscape(args.media.name)}</MediaName>
      <MediaURL>${xmlEscape(args.media.url)}</MediaURL>
    </MessageMedia>`
    : "";
  const body = `<?xml version="1.0" encoding="utf-8"?>
<AddMemberMessageAAQToPartnerRequest xmlns="urn:ebay:apis:eBLBaseComponents">
  <ItemID>${xmlEscape(args.itemId)}</ItemID>
  <MemberMessage>
    <Subject>${xmlEscape(args.subject)}</Subject>
    <Body>${xmlEscape(args.body)}</Body>
    <QuestionType>Shipping</QuestionType>
    <RecipientID>${xmlEscape(args.recipientId)}</RecipientID>${media}
  </MemberMessage>
</AddMemberMessageAAQToPartnerRequest>`;
  const xml = await tradingCall("AddMemberMessageAAQToPartner", marketplace, accessToken, body, false);
  return parseTradingAck(xml);
}

/**
 * Satıcının geri bildirim puanı + eBay kayıt tarihi + kayıtlı ülkesi (GetUser, kimliksiz = token sahibi).
 * Kayıtlı ülke yalnız DetailLevel=ReturnAll ile geliyor (2026-12-20 gerçek hesaplarda doğrulandı).
 * Yeni hesap tespiti için kullanılır (upload-plan.ts). Başarısızsa alanlar null döner.
 */
export async function fetchSellerUserInfo(marketplace: string, accessToken: string): Promise<ParsedUserInfo> {
  const body = `<?xml version="1.0" encoding="utf-8"?>
<GetUserRequest xmlns="urn:ebay:apis:eBLBaseComponents">
  <DetailLevel>ReturnAll</DetailLevel>
  <ErrorLanguage>en_US</ErrorLanguage>
  <WarningLevel>High</WarningLevel>
</GetUserRequest>`;
  const xml = await tradingCall("GetUser", marketplace, accessToken, body);
  return parseGetUserResponse(xml);
}
