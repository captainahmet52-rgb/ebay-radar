// eBay Trading API (XML) yanıt ayrıştırıcı — SAF fonksiyon, ağ/env yok.
//
// Neden ayrı dosya: Trading API yanıtı XML'dir ve ayrıştırma en kırılgan kısımdır.
// Burayı tamamen saf (network'süz) tutarak fixture XML'lerle %100 test edebiliyoruz
// — canlı eBay hesabı olmadan bile. Ağ çağrısı trading.ts'te, bu modülü kullanır.
//
// GetMyeBaySelling yanıt yapısı (ActiveList):
//   GetMyeBaySellingResponse > ActiveList > ItemArray > Item[]
//   Item: ItemID, SKU?, Title, Quantity, SellingStatus{CurrentPrice@currencyID, QuantitySold},
//         PictureDetails{GalleryURL?}, Site?
//   Pagination: ActiveList > PaginationResult{TotalNumberOfPages, TotalNumberOfEntries}

import { XMLParser } from "fast-xml-parser";

// parseTagValue:false → her şey string kalır. ItemID gibi büyük sayıların
// kayan-nokta hassasiyetini KAYBETMEMEK için kritik; sayıları biz elle parse ederiz.
const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  textNodeName: "#text",
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
  // Varsayılan sınır yanıt başına 1000 entity; eBay mesaj gövdesi kaçışlı HTML olduğundan 20 binden fazla içerebiliyor.
  processEntities: { enabled: true, maxTotalExpansions: 1_000_000 },
});

export interface ParsedEbayListing {
  ebayItemId: string;
  ebaySku: string | null;
  title: string | null;
  price: number | null;
  currency: string;
  quantityAvailable: number | null;
  imageUrl: string | null;
  site: string | null;
}

export interface ParsedListingsPage {
  // Success | Warning | Failure | Unknown
  ack: string;
  listings: ParsedEbayListing[];
  totalPages: number | null;
  totalEntries: number | null;
  errors: string[];
}

// ─── Küçük yardımcılar (fast-xml-parser şekline dayanıklı) ──────────────────────

type XmlNode = unknown;

/** Tek eleman obje, çok eleman dizi döner; ikisini de diziye normalize eder. */
function toArray<T>(v: T | T[] | null | undefined): T[] {
  if (v === null || v === undefined) return [];
  return Array.isArray(v) ? v : [v];
}

/** Düğümün metin değeri: ya düz string ya { "#text": "..." } (attribute'lu düğüm). */
function textOf(node: XmlNode): string | null {
  if (node === null || node === undefined) return null;
  if (typeof node === "string") return node.trim() === "" ? null : node;
  if (typeof node === "number" || typeof node === "boolean") return String(node);
  if (typeof node === "object") {
    const t = (node as Record<string, unknown>)["#text"];
    if (typeof t === "string") return t.trim() === "" ? null : t;
    if (typeof t === "number") return String(t);
  }
  return null;
}

/** Attribute değeri: { "@_currencyID": "USD" } → attrOf(node,"currencyID") = "USD". */
function attrOf(node: XmlNode, name: string): string | null {
  if (node && typeof node === "object") {
    const v = (node as Record<string, unknown>)[`@_${name}`];
    if (typeof v === "string" && v.trim() !== "") return v;
  }
  return null;
}

function toInt(node: XmlNode): number | null {
  const s = textOf(node);
  if (s === null) return null;
  const n = parseInt(s, 10);
  return Number.isFinite(n) ? n : null;
}

function toFloat(s: string | null): number | null {
  if (s === null) return null;
  const n = parseFloat(s);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** Bir <Item> düğümünü düz ParsedEbayListing'e çevirir. */
function mapItem(item: Record<string, unknown>): ParsedEbayListing | null {
  const ebayItemId = textOf(item.ItemID);
  // ItemID olmadan ilan anlamsız — atla (parser çağıranı kirletmesin)
  if (!ebayItemId) return null;

  const sellingStatus = (item.SellingStatus ?? {}) as Record<string, unknown>;
  const currentPrice = sellingStatus.CurrentPrice;
  const price = toFloat(textOf(currentPrice));
  const currency = attrOf(currentPrice, "currencyID") ?? "USD";

  // Mevcut adet = listelenen toplam − satılan
  const total = toInt(item.Quantity);
  const sold = toInt(sellingStatus.QuantitySold) ?? 0;
  const quantityAvailable = total !== null ? Math.max(0, total - sold) : null;

  const pictureDetails = (item.PictureDetails ?? {}) as Record<string, unknown>;
  const imageUrl = textOf(pictureDetails.GalleryURL);

  return {
    ebayItemId,
    ebaySku: textOf(item.SKU),
    title: textOf(item.Title),
    price,
    currency,
    quantityAvailable,
    imageUrl,
    site: textOf(item.Site),
  };
}

/** Errors düğümünden okunur hata mesajları çıkarır. */
function extractErrors(root: Record<string, unknown>): string[] {
  const errors = toArray(root.Errors as XmlNode);
  const out: string[] = [];
  for (const e of errors) {
    if (e && typeof e === "object") {
      const obj = e as Record<string, unknown>;
      const msg = textOf(obj.LongMessage) ?? textOf(obj.ShortMessage);
      const code = textOf(obj.ErrorCode);
      if (msg) out.push(code ? `[${code}] ${msg}` : msg);
    }
  }
  return out;
}

/**
 * GetMyeBaySelling XML yanıtını ayrıştırır.
 * @param xml   Ham XML metni (eBay'den dönen body)
 * @param container Hangi liste: ActiveList (varsayılan) | SoldList | UnsoldList | ScheduledList
 */
export function parseGetMyeBaySellingResponse(
  xml: string,
  container: string = "ActiveList"
): ParsedListingsPage {
  let parsed: Record<string, unknown>;
  try {
    parsed = parser.parse(xml) as Record<string, unknown>;
  } catch {
    return { ack: "Failure", listings: [], totalPages: null, totalEntries: null, errors: ["XML ayrıştırılamadı"] };
  }

  const root = (parsed.GetMyeBaySellingResponse ?? {}) as Record<string, unknown>;
  const ack = textOf(root.Ack) ?? "Unknown";
  const errors = extractErrors(root);

  const list = (root[container] ?? {}) as Record<string, unknown>;
  const pagination = (list.PaginationResult ?? {}) as Record<string, unknown>;
  const totalPages = toInt(pagination.TotalNumberOfPages);
  const totalEntries = toInt(pagination.TotalNumberOfEntries);

  const itemArray = (list.ItemArray ?? {}) as Record<string, unknown>;
  const rawItems = toArray(itemArray.Item as XmlNode);
  const listings: ParsedEbayListing[] = [];
  for (const raw of rawItems) {
    if (raw && typeof raw === "object") {
      const mapped = mapItem(raw as Record<string, unknown>);
      if (mapped) listings.push(mapped);
    }
  }

  return { ack, listings, totalPages, totalEntries, errors };
}

export interface TradingAck {
  // Success | Warning | Failure | Unknown
  ack: string;
  errors: string[];
}

/**
 * Yazma çağrılarının (ReviseInventoryStatus vb.) yanıtından sadece Ack + hata çıkarır.
 * Hangi *Response kökü olduğu önemli değil; ilk kök düğüm içinden Ack/Errors okunur.
 */
export function parseTradingAck(xml: string): TradingAck {
  let parsed: Record<string, unknown>;
  try {
    parsed = parser.parse(xml) as Record<string, unknown>;
  } catch {
    return { ack: "Failure", errors: ["XML ayrıştırılamadı"] };
  }
  // İlk *Response kökünü bul (xml deklarasyonu parse'ta görünmez)
  const rootKey = Object.keys(parsed).find((k) => k.endsWith("Response"));
  const root = (rootKey ? parsed[rootKey] : {}) as Record<string, unknown>;
  const ack = textOf(root.Ack) ?? "Unknown";
  return { ack, errors: extractErrors(root) };
}

// ─── GeteBayDetails > ShippingServiceDetails ────────────────────────────────────

/** GetItem: yalnız kesin bitmiş ilanda true (Completed/Ended ya da hata 17 = ilan yok). */
export function parseGetItemEnded(xml: string): boolean {
  let root: Record<string, unknown>;
  try {
    root = ((parser.parse(xml) as Record<string, unknown>).GetItemResponse ?? {}) as Record<string, unknown>;
  } catch {
    return false;
  }
  const ack = textOf(root.Ack);
  if (ack === "Failure") return extractErrors(root).some((e) => e.startsWith("[17]"));
  if (ack !== "Success" && ack !== "Warning") return false;
  const item = (root.Item ?? {}) as Record<string, unknown>;
  const status = textOf(((item.SellingStatus ?? {}) as Record<string, unknown>).ListingStatus);
  return status === "Completed" || status === "Ended";
}

export interface ParsedShippingService {
  code: string;
  international: boolean;
  validForSelling: boolean;
  serviceTypes: string[];
  category: string | null;
}

/** Pazarın kargo servis listesini ayrıştırır (saf). Ack Failure → boş liste. */
export function parseShippingServiceDetails(xml: string): ParsedShippingService[] {
  const doc = parser.parse(xml) as Record<string, unknown>;
  const root = (doc.GeteBayDetailsResponse ?? {}) as Record<string, unknown>;
  if (textOf(root.Ack) === "Failure") return [];
  const out: ParsedShippingService[] = [];
  for (const raw of toArray(root.ShippingServiceDetails as unknown)) {
    const row = raw as Record<string, unknown>;
    const code = textOf(row.ShippingService);
    if (!code) continue;
    out.push({
      code,
      international: textOf(row.InternationalService) === "true",
      validForSelling: textOf(row.ValidForSellingFlow) === "true",
      serviceTypes: toArray(row.ServiceType as unknown)
        .map((t) => textOf(t))
        .filter((t): t is string => Boolean(t)),
      category: textOf(row.ShippingCategory),
    });
  }
  return out;
}

// ─── UploadSiteHostedPictures ───────────────────────────────────────────────────

export interface UploadedPicture {
  ok: boolean;
  fullUrl: string | null;
  errors: string[];
}

/** UploadSiteHostedPictures yanıtından eBay'de barınan (EPS) görsel URL'sini çıkarır. */
export function parseUploadPictureResponse(xml: string): UploadedPicture {
  const { ack, errors } = parseTradingAck(xml);
  let fullUrl: string | null = null;
  try {
    const parsed = parser.parse(xml) as Record<string, unknown>;
    const root = (parsed.UploadSiteHostedPicturesResponse ?? {}) as Record<string, unknown>;
    const details = (root.SiteHostedPictureDetails ?? {}) as Record<string, unknown>;
    fullUrl = textOf(details.FullURL as XmlNode);
  } catch {
    fullUrl = null;
  }
  const ok = (ack === "Success" || ack === "Warning") && Boolean(fullUrl);
  return { ok, fullUrl, errors };
}

/** XML metin düğümü için kaçış (kullanıcı/AI metni XML'e girerken). */
export function xmlEscape(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

// ─── GetMemberMessages (AskSellerQuestion) ─────────────────────────────────────

export interface ParsedMemberMessage {
  messageId: string;
  itemId: string | null;
  itemTitle: string | null;
  senderId: string | null;
  subject: string | null;
  body: string;
  questionType: string | null;
  status: string | null;
  createdAt: string | null;
}

/** Alıcı sorularını ayrıştırır; Ack=Failure → boş liste (saf). */
export function parseMemberMessages(xml: string): { messages: ParsedMemberMessage[]; hasMore: boolean } {
  let parsed: Record<string, unknown>;
  try {
    parsed = parser.parse(xml) as Record<string, unknown>;
  } catch {
    return { messages: [], hasMore: false };
  }
  const root = (parsed.GetMemberMessagesResponse ?? {}) as Record<string, unknown>;
  if (textOf(root.Ack as XmlNode) === "Failure") return { messages: [], hasMore: false };
  const container = (root.MemberMessage ?? {}) as Record<string, unknown>;
  const out: ParsedMemberMessage[] = [];
  for (const ex of toArray(container.MemberMessageExchange as Record<string, unknown> | Record<string, unknown>[])) {
    const q = (ex.Question ?? {}) as Record<string, unknown>;
    const item = (ex.Item ?? {}) as Record<string, unknown>;
    const messageId = textOf(q.MessageID as XmlNode);
    const body = textOf(q.Body as XmlNode);
    if (!messageId || !body) continue;
    out.push({
      messageId,
      itemId: textOf(item.ItemID as XmlNode),
      itemTitle: textOf(item.Title as XmlNode),
      senderId: textOf(q.SenderID as XmlNode),
      subject: textOf(q.Subject as XmlNode),
      body,
      questionType: textOf(q.QuestionType as XmlNode),
      status: textOf(ex.MessageStatus as XmlNode),
      createdAt: textOf(ex.CreationDate as XmlNode),
    });
  }
  return { messages: out, hasMore: textOf(root.HasMoreItems as XmlNode) === "true" };
}

// ─── GetMyMessages (eBay'in kendi mesajları: kısıtlama / limit / politika) ──────

export const NOTICE_BODY_MAX = 4000;
const HTML_ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"', ndash: "-", mdash: "-", hellip: "..." };

/** eBay mesaj gövdesi (HTML) → düz metin: script/style at, satır sonlarını koru, varlıkları çöz, e-postaları maskele, kırp (saf). */
export function htmlToPlainText(html: string, max: number = NOTICE_BODY_MAX): string {
  const text = html
    .replace(/<(script|style|head)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<\s*(br|\/p|\/div|\/tr|\/li|\/h[1-6])\b[^>]*>/gi, "\n")
    .replace(/<[^>]*>/g, " ")
    .replace(/&#(\d{1,6});/g, (_, n: string) => (Number(n) < 0x110000 ? String.fromCodePoint(Number(n)) : " "))
    .replace(/&#x([0-9a-f]{1,6});/gi, (_, h: string) => (parseInt(h, 16) < 0x110000 ? String.fromCodePoint(parseInt(h, 16)) : " "))
    .replace(/&([a-z]+);/gi, (m, name: string) => HTML_ENTITIES[name.toLowerCase()] ?? m)
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[e-posta]")
    .replace(/[ \t\f\v\u00a0]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export interface ParsedMyMessageHeader {
  messageId: string;
  sender: string | null;
  subject: string | null;
  receivedAt: string | null;
}

export interface ParsedMyMessage extends ParsedMyMessageHeader {
  /** Düz metin (HTML temizlenmiş, kırpılmış) */
  body: string;
}

/** Ack=Failure / ayrıştırılamayan yanıt SESSİZCE boş liste olmasın: eBay'in hata kodu+mesajıyla fırlatır (job logunda görünür). */
function parseMyMessagesRoot(xml: string): Record<string, unknown> {
  let parsed: Record<string, unknown>;
  try {
    parsed = parser.parse(xml) as Record<string, unknown>;
  } catch (err) {
    throw new Error(`GetMyMessages yanıtı ayrıştırılamadı: ${err instanceof Error ? err.message : "geçersiz XML"}`);
  }
  const root = parsed.GetMyMessagesResponse as Record<string, unknown> | undefined;
  if (!root || typeof root !== "object") throw new Error("GetMyMessages yanıtı ayrıştırılamadı (beklenen düğüm yok)");
  if (textOf(root.Ack as XmlNode) === "Failure") {
    const errs = toArray(root.Errors as Record<string, unknown> | Record<string, unknown>[]).map((e) => {
      const code = textOf(e.ErrorCode as XmlNode);
      const msg = textOf(e.LongMessage as XmlNode) ?? textOf(e.ShortMessage as XmlNode) ?? "bilinmeyen hata";
      return `${code ? `[${code}] ` : ""}${textOf(e.ShortMessage as XmlNode) && textOf(e.LongMessage as XmlNode) ? `${textOf(e.ShortMessage as XmlNode)} — ` : ""}${msg}`;
    });
    throw new Error(`GetMyMessages hata: ${errs.join("; ") || "Ack=Failure"}`.slice(0, 500));
  }
  return root;
}

function myMessageNodes(root: Record<string, unknown>): Record<string, unknown>[] {
  const container = (root.Messages ?? {}) as Record<string, unknown>;
  return toArray(container.Message as Record<string, unknown> | Record<string, unknown>[]);
}

/** ReturnHeaders yanıtı (Failure/bozuk yanıt → Error fırlatır): yalnız GÖNDERENİ "eBay" olan mesajlar (büyük/küçük harf duyarsız, tam eşleşme) (saf). */
export function parseEbayNoticeHeaders(xml: string): { headers: ParsedMyMessageHeader[]; totalPages: number } {
  const root = parseMyMessagesRoot(xml);
  const headers: ParsedMyMessageHeader[] = [];
  for (const m of myMessageNodes(root)) {
    const messageId = textOf(m.MessageID as XmlNode);
    const sender = textOf(m.Sender as XmlNode);
    if (!messageId || sender?.trim().toLowerCase() !== "ebay") continue;
    headers.push({
      messageId,
      sender,
      subject: textOf(m.Subject as XmlNode),
      receivedAt: textOf(m.ReceiveDate as XmlNode),
    });
  }
  const pages = Number(textOf(((root.PaginationResult ?? {}) as Record<string, unknown>).TotalNumberOfPages as XmlNode) ?? "1");
  return { headers, totalPages: Number.isFinite(pages) ? pages : 1 };
}

/** ReturnMessages yanıtı: gövdeler düz metne çevrilir. Gönderen "eBay" değilse atlanır (saf). */
export function parseMyMessageBodies(xml: string): ParsedMyMessage[] {
  const root = parseMyMessagesRoot(xml);
  const out: ParsedMyMessage[] = [];
  for (const m of myMessageNodes(root)) {
    const messageId = textOf(m.MessageID as XmlNode);
    const sender = textOf(m.Sender as XmlNode);
    if (!messageId || sender?.trim().toLowerCase() !== "ebay") continue;
    const raw = textOf(m.Text as XmlNode) ?? textOf(m.Content as XmlNode) ?? "";
    out.push({
      messageId,
      sender,
      subject: textOf(m.Subject as XmlNode),
      receivedAt: textOf(m.ReceiveDate as XmlNode),
      body: htmlToPlainText(raw),
    });
  }
  return out;
}

// ─── GetUser: geri bildirim puanı + kayıt tarihi ────────────────────────────────

export interface ParsedUserInfo {
  ack: string;
  /** Satıcının geri bildirim puanı (null = okunamadı). */
  feedbackScore: number | null;
  /** eBay'e kayıt tarihi (null = okunamadı). */
  registrationDate: Date | null;
  /** Hesabın kayıtlı olduğu ülke, ISO-2 (null = okunamadı). Adresin kalanı bilerek okunmaz. */
  registrationCountry: string | null;
}

/** GetUser yanıtından <User><FeedbackScore>, <RegistrationDate> ve <RegistrationAddress><Country> alır. */
export function parseGetUserResponse(xml: string): ParsedUserInfo {
  let parsed: Record<string, unknown>;
  try {
    parsed = parser.parse(xml) as Record<string, unknown>;
  } catch {
    return { ack: "Failure", feedbackScore: null, registrationDate: null, registrationCountry: null };
  }
  const root = (parsed.GetUserResponse ?? {}) as Record<string, unknown>;
  const ack = textOf(root.Ack) ?? "Unknown";
  const user = (root.User ?? {}) as Record<string, unknown>;
  const regText = textOf(user.RegistrationDate);
  const reg = regText ? new Date(regText) : null;
  return {
    ack,
    feedbackScore: toInt(user.FeedbackScore),
    registrationDate: reg && !Number.isNaN(reg.getTime()) ? reg : null,
    registrationCountry: textOf((user.RegistrationAddress as Record<string, unknown> | undefined)?.Country),
  };
}
