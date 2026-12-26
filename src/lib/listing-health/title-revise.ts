// Yayındaki bir ilanın başlığını/özelliklerini yeniler + izleyici sayısını okur.
//
//  • Inventory API ilanı (bizim yayınladığımız): inventory_item GET → product.title/description/aspects
//    değişir → PUT (createOrReplaceInventoryItem). Yayındaki teklif (offer) otomatik güncellenir.
//    PUT TÜM kaydı değiştirdiği için yalnız izinli alanlar geri gönderilir (görseller korunur).
//  • Legacy (içe aktarılmış) ilan: Trading API ReviseFixedPriceItem — yalnız <Title>.
//  • İzleyici sayısı: Trading API GetItem (IncludeWatchCount) — yalnız rotasyon adaylarında çağrılır
//    (traffic report izleyici sayısı VERMEZ).
//
// Token ASLA loglanmaz. Hata mesajları kısaltılır.

import { XMLParser } from "fast-xml-parser";
import { prisma } from "@/lib/prisma";
import { resolveEbayMarketplace } from "@/lib/ebay-markets";
import { EbayClient } from "@/lib/ebay/client";
import { getValidToken } from "@/lib/ebay/oauth";
import { siteIdForMarketplace } from "@/lib/ebay/trading";
import { parseTradingAck, xmlEscape } from "@/lib/ebay/trading-parser";

const COMPATIBILITY_LEVEL = "1193";
const TRADING_TIMEOUT_MS = 30_000;

function tradingUrl(): string {
  return process.env.EBAY_SANDBOX === "true"
    ? "https://api.sandbox.ebay.com/ws/api.dll"
    : "https://api.ebay.com/ws/api.dll";
}

async function tradingXml(callName: string, marketplace: string, token: string, body: string): Promise<string> {
  const res = await fetch(tradingUrl(), {
    method: "POST",
    headers: {
      "X-EBAY-API-CALL-NAME": callName,
      "X-EBAY-API-SITEID": siteIdForMarketplace(marketplace),
      "X-EBAY-API-COMPATIBILITY-LEVEL": COMPATIBILITY_LEVEL,
      "X-EBAY-API-IAF-TOKEN": token,
      "Content-Type": "text/xml",
    },
    body,
    signal: AbortSignal.timeout(TRADING_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`eBay Trading ${callName}: HTTP ${res.status}`);
  return res.text();
}

function assertItemId(itemId: string): void {
  if (!/^\d{6,20}$/.test(itemId)) throw new Error("Geçersiz eBay ItemID");
}

// ─── İzleyici sayısı ───────────────────────────────────────────────────────────

const parser = new XMLParser({ ignoreAttributes: true });

export function parseWatchCount(xml: string): number | null {
  try {
    const doc = parser.parse(xml) as { GetItemResponse?: { Item?: { WatchCount?: unknown } } };
    const raw = doc.GetItemResponse?.Item?.WatchCount;
    // WatchCount hiç izleyen yoksa eBay'de alan HİÇ dönmeyebilir → 0
    if (raw === undefined) return doc.GetItemResponse?.Item ? 0 : null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

/** İlanın izleyici sayısı; okunamazsa null (çağıran ilanı kapatmaz). */
export async function fetchWatchCount(
  ebayAccountId: string,
  marketplace: string,
  itemId: string
): Promise<number | null> {
  try {
    assertItemId(itemId);
    const token = await getValidToken(ebayAccountId);
    const body = `<?xml version="1.0" encoding="utf-8"?>
<GetItemRequest xmlns="urn:ebay:apis:eBLBaseComponents">
  <ErrorLanguage>en_US</ErrorLanguage>
  <ItemID>${itemId}</ItemID>
  <IncludeWatchCount>true</IncludeWatchCount>
  <DetailLevel>ReturnAll</DetailLevel>
</GetItemRequest>`;
    const xml = await tradingXml("GetItem", marketplace, token, body);
    return parseWatchCount(xml);
  } catch {
    return null;
  }
}

// ─── Legacy başlık ─────────────────────────────────────────────────────────────

export async function reviseLegacyTitle(
  ebayAccountId: string,
  marketplace: string,
  itemId: string,
  title: string
): Promise<void> {
  assertItemId(itemId);
  const token = await getValidToken(ebayAccountId);
  const body = `<?xml version="1.0" encoding="utf-8"?>
<ReviseFixedPriceItemRequest xmlns="urn:ebay:apis:eBLBaseComponents">
  <ErrorLanguage>en_US</ErrorLanguage>
  <Item>
    <ItemID>${itemId}</ItemID>
    <Title>${xmlEscape(title)}</Title>
  </Item>
</ReviseFixedPriceItemRequest>`;
  const xml = await tradingXml("ReviseFixedPriceItem", marketplace, token, body);
  const { ack, errors } = parseTradingAck(xml);
  if (ack !== "Success" && ack !== "Warning") {
    throw new Error(`ReviseFixedPriceItem ${ack}: ${errors.join("; ").slice(0, 200) || "bilinmeyen hata"}`);
  }
}

// ─── Inventory API başlık/özellik ──────────────────────────────────────────────

export interface InventoryCopy {
  title: string;
  description: string;
  aspects: Record<string, string[]>;
}

interface InventoryItemShape {
  availability?: unknown;
  condition?: unknown;
  conditionDescription?: unknown;
  locale?: unknown;
  packageWeightAndSize?: unknown;
  product?: { title?: string; description?: string; aspects?: Record<string, string[]>; [k: string]: unknown };
}

/** Yalnız createOrReplaceInventoryItem'ın kabul ettiği alanlar (GET'teki sku vb. salt-okunurlar atılır). */
export function buildInventoryPut(existing: InventoryItemShape, copy: InventoryCopy): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of ["availability", "condition", "conditionDescription", "locale", "packageWeightAndSize"] as const) {
    if (existing[key] !== undefined) out[key] = existing[key];
  }
  const product = existing.product ?? {};
  out.product = {
    ...product, // imageUrls, brand, mpn, ean vb. korunur
    title: copy.title,
    description: copy.description,
    aspects: { ...(product.aspects ?? {}), ...copy.aspects },
  };
  return out;
}

export async function reviseInventoryCopy(
  ebayAccountId: string,
  sku: string,
  copy: InventoryCopy,
  /** Yazmadan önce son dokunuş; ilandaki mevcut eBay görsellerini alır. */
  finish?: (copy: InventoryCopy, imageUrls: string[]) => InventoryCopy
): Promise<string | null> {
  const token = await getValidToken(ebayAccountId);
  const account = await prisma.ebayAccount.findUnique({ where: { id: ebayAccountId }, select: { marketplace: true } });
  const { locale } = resolveEbayMarketplace(account?.marketplace);
  const client = new EbayClient(token, undefined, () => getValidToken(ebayAccountId), locale);
  const path = `/sell/inventory/v1/inventory_item/${encodeURIComponent(sku)}`;
  const existing = await client.get<InventoryItemShape>(path);
  const images = existing.product?.imageUrls;
  const next = finish ? finish(copy, Array.isArray(images) ? images : []) : copy;
  await client.put(path, buildInventoryPut(existing, next));
  return typeof existing.product?.title === "string" ? existing.product.title : null;
}

/** Teklifin (offer) kategorisi — AI özellik üretimi için gerekir. Okunamazsa null. */
export async function fetchOfferCategoryId(ebayAccountId: string, offerId: string): Promise<string | null> {
  try {
    const token = await getValidToken(ebayAccountId);
    const client = new EbayClient(token, undefined, () => getValidToken(ebayAccountId));
    const offer = await client.get<{ categoryId?: string }>(`/sell/inventory/v1/offer/${encodeURIComponent(offerId)}`);
    return typeof offer.categoryId === "string" ? offer.categoryId : null;
  } catch {
    return null;
  }
}
