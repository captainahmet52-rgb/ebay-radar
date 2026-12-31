// eBay Sell Fulfillment API orkestrasyonu
//
// Üç işlev:
//   getNewOrders             — işlenmemiş (NOT_STARTED) siparişleri çeker
//   cancelOrder              — siparişi iptal eder (out-of-stock vb.)
//   createShippingFulfillment — kargo/tracking ekler, fulfillmentId döner
//
// Güvenlik: token/secret ASLA log'a veya hata mesajına yazılmaz.
// Token her zaman getValidToken üzerinden alınır (gerekirse otomatik yenilenir).
// 401 alınırsa EbayClient onRefresh ile token'ı tazeler.

import { EbayClient } from "@/lib/ebay/client";
import { getValidToken } from "@/lib/ebay/oauth";
import type { PurchaseOrderView } from "@/lib/order-bot/ebay-check";

// ─── Tipler ──────────────────────────────────────────────────────────────────

/** Alıcı kargo adresi (PII — managed fulfillment için Amazon'dan alırken gerekir) */
export interface EbayShipTo {
  name?: string;
  line1?: string;
  line2?: string;
  city?: string;
  state?: string;
  zip?: string;
  country?: string;
  phone?: string;
}

/** poll-orders'ın ihtiyaç duyduğu sadeleştirilmiş sipariş şekli */
export interface EbayOrder {
  orderId: string;
  lineItems: Array<{ sku?: string; listingId?: string; lineItemId: string }>;
  /** Satıcının satış tutarı (eBay'in toplayıp kendi ödediği vergi hariç) — kâr hesabı için */
  totalAmount?: string;
  buyerUsername?: string;
  shipTo?: EbayShipTo;
  /** totalMarketplaceFee.value — eBay'in kestiği toplam */
  marketplaceFee?: number;
  /** Reklam kampanyasından satış (eBay yalnız true ise bildirir) */
  soldViaAd?: boolean;
  creationDate?: string;
}

// ─── eBay API ham yanıt şekilleri ──────────────────────────────────────────────

interface EbayAmount {
  value?: string;
  currency?: string;
}

interface EbayLineItem {
  lineItemId?: string;
  sku?: string;
  legacyItemId?: string; // marketplace listing ID
  quantity?: number;
  properties?: { soldViaAdCampaign?: boolean };
}

interface EbayContactAddress {
  addressLine1?: string;
  addressLine2?: string;
  city?: string;
  stateOrProvince?: string;
  postalCode?: string;
  countryCode?: string;
}

interface EbayShipToRaw {
  fullName?: string;
  contactAddress?: EbayContactAddress;
  primaryPhone?: { phoneNumber?: string };
}

interface EbayFulfillmentStartInstruction {
  shippingStep?: { shipTo?: EbayShipToRaw };
}

interface EbayRawOrder {
  orderId?: string;
  orderPaymentStatus?: string;
  orderFulfillmentStatus?: string;
  cancelStatus?: { cancelState?: string };
  lineItems?: EbayLineItem[];
  totalFeeBasisAmount?: EbayAmount;
  pricingSummary?: { total?: EbayAmount };
  totalMarketplaceFee?: EbayAmount;
  creationDate?: string;
  buyer?: { username?: string };
  fulfillmentStartInstructions?: EbayFulfillmentStartInstruction[];
}

interface GetOrdersResponse {
  orders?: EbayRawOrder[];
  total?: number;
}

// ─── İptal sebebi normalizasyonu (EU iade güvenli varsayılanı) ─────────────────

const SAFE_CANCEL_REASON = "BUYER_ASKED_CANCEL";

/** eBay'in kabul ettiği cancelReason enum değerleri */
const KNOWN_CANCEL_REASONS = [
  "OUT_OF_STOCK",
  "BUYER_ASKED_CANCEL",
  "ADDRESS_ISSUES",
  "ORDER_MISTAKE",
];

/**
 * Bilinmeyen / EU'ya özgü iade sebeplerini eBay'in kabul ettiği güvenli
 * varsayılana düşürür. Bilinen bir enum ise olduğu gibi geçirir.
 */
function normalizeCancelReason(reason: string): string {
  return KNOWN_CANCEL_REASONS.includes(reason) ? reason : SAFE_CANCEL_REASON;
}

// ─── Yardımcılar ───────────────────────────────────────────────────────────────

/** Bir EbayAccount için geçerli token ile EbayClient üretir. Token log'lanmaz. */
async function buildClient(ebayAccountId: string): Promise<EbayClient> {
  const token = await getValidToken(ebayAccountId);
  // 401 alınırsa client onRefresh ile tazelenmiş token'ı yeniden çeksin.
  return new EbayClient(token, undefined, () => getValidToken(ebayAccountId));
}

/** Ham eBay order'ını sadeleştirilmiş EbayOrder şekline çevirir. */
function mapOrder(raw: EbayRawOrder): EbayOrder | null {
  if (!raw.orderId) {
    return null;
  }

  const lineItems = (raw.lineItems ?? [])
    .filter((li): li is EbayLineItem & { lineItemId: string } =>
      typeof li.lineItemId === "string"
    )
    .map((li) => ({
      lineItemId: li.lineItemId,
      sku: li.sku ?? undefined,
      listingId: li.legacyItemId ?? undefined,
    }));

  const fee = Number.parseFloat(raw.totalMarketplaceFee?.value ?? "");

  return {
    orderId: raw.orderId,
    // 0 = henüz hesaplanmamış; yazılırsa kâr şişer
    marketplaceFee: fee > 0 ? fee : undefined,
    soldViaAd: (raw.lineItems ?? []).some((li) => li.properties?.soldViaAdCampaign === true) || undefined,
    creationDate: raw.creationDate,
    lineItems,
    // totalFeeBasisAmount eBay'in topladığı vergiyi içerir; satıcıya geçmez, kârı şişirir
    totalAmount: raw.pricingSummary?.total?.value ?? raw.totalFeeBasisAmount?.value ?? undefined,
    buyerUsername: raw.buyer?.username ?? undefined,
    shipTo: mapShipTo(raw),
  };
}

/** Alıcı kargo adresi (varsa) — managed fulfillment için */
function mapShipTo(raw: EbayRawOrder): EbayShipTo | undefined {
  const rawShip = raw.fulfillmentStartInstructions?.[0]?.shippingStep?.shipTo;
  const addr = rawShip?.contactAddress;
  return rawShip
    ? {
        name: rawShip.fullName ?? undefined,
        line1: addr?.addressLine1 ?? undefined,
        line2: addr?.addressLine2 ?? undefined,
        city: addr?.city ?? undefined,
        state: addr?.stateOrProvince ?? undefined,
        zip: addr?.postalCode ?? undefined,
        country: addr?.countryCode ?? undefined,
        phone: rawShip.primaryPhone?.phoneNumber ?? undefined,
      }
    : undefined;
}

// ─── 1. Yeni siparişleri çek ───────────────────────────────────────────────────

/**
 * NOT_STARTED (henüz işlenmemiş) siparişleri çeker.
 * createdAfter verilirse sadece o tarihten sonra oluşturulanları getirir.
 */
export async function getNewOrders(
  ebayAccountId: string,
  createdAfter?: Date
): Promise<EbayOrder[]> {
  const client = await buildClient(ebayAccountId);

  // eBay filter sözdizimi: noktalı virgülle ayrılmış filtre çiftleri.
  // eBay tek başına {NOT_STARTED} değerini reddeder (hata 30800); kısmen gönderilmişler aşağıda elenir.
  let filter = "orderfulfillmentstatus:{NOT_STARTED|IN_PROGRESS}";
  if (createdAfter) {
    // creationdate:[2024-01-01T00:00:00.000Z..] — açık üst sınırlı aralık
    filter += `,creationdate:[${createdAfter.toISOString()}..]`;
  }

  const response = await client.get<GetOrdersResponse>(
    "/sell/fulfillment/v1/order",
    { filter, limit: "200" }
  );

  const orders: EbayOrder[] = [];
  for (const raw of response.orders ?? []) {
    if (raw.orderFulfillmentStatus === "IN_PROGRESS") continue;
    const mapped = mapOrder(raw);
    if (mapped) {
      orders.push(mapped);
    }
  }

  return orders;
}

// ─── 1b. Satın alma öncesi canlı sipariş okuması ───────────────────────────────

/**
 * Sipariş botu satın almadan hemen önce siparişi eBay'den okur (ödeme, iptal, adet, adres).
 * Hata fırlatır (çağıran o turu atlar, siparişe dokunmaz). Alıcı adresi (PII) loglanmaz.
 */
export async function getOrderForPurchase(ebayAccountId: string, ebayOrderId: string): Promise<PurchaseOrderView> {
  const client = await buildClient(ebayAccountId);
  const raw = await client.get<EbayRawOrder>(`/sell/fulfillment/v1/order/${encodeURIComponent(ebayOrderId)}`);
  const lines = raw.lineItems ?? [];
  return {
    paymentStatus: raw.orderPaymentStatus,
    cancelState: raw.cancelStatus?.cancelState,
    fulfillmentStatus: raw.orderFulfillmentStatus,
    lineItemCount: lines.length,
    lineItems: lines.map((li) => ({ legacyItemId: li.legacyItemId, quantity: typeof li.quantity === "number" ? li.quantity : undefined })),
    shipTo: mapShipTo(raw),
  };
}

// ─── 2. Siparişi iptal et ──────────────────────────────────────────────────────

/**
 * Siparişi iptal eder. reason eBay enum'ında değilse güvenli varsayılana düşer.
 * Başarı → void. Hata fırlatılır (çağıran job retry yapar).
 */
export async function cancelOrder(
  ebayAccountId: string,
  orderId: string,
  reason: string
): Promise<void> {
  const client = await buildClient(ebayAccountId);
  const cancelReason = normalizeCancelReason(reason);

  await client.post<void>(
    `/sell/fulfillment/v1/order/${encodeURIComponent(orderId)}/cancel`,
    { cancelReason }
  );
}

// ─── 3. Kargo fulfillment oluştur ──────────────────────────────────────────────

/**
 * Sipariş için kargo/tracking ekler. Response'tan fulfillmentId döner.
 * fulfillmentId dönmezse hata fırlatılır (sessiz başarı yok).
 */
export async function createShippingFulfillment(
  ebayAccountId: string,
  orderId: string,
  trackingNumber: string,
  carrier: string,
  lineItemId: string
): Promise<string> {
  const client = await buildClient(ebayAccountId);
  const path = `/sell/fulfillment/v1/order/${encodeURIComponent(orderId)}/shipping_fulfillment`;
  const findExisting = async (): Promise<string | undefined> => {
    const response = await client.get<{ fulfillments?: Array<{ fulfillmentId?: string; shipmentTrackingNumber?: string }> }>(path);
    const normalizedTracking = trackingNumber.replace(/\s+/g, "").toLowerCase();
    return response.fulfillments?.find((item) =>
      item.shipmentTrackingNumber?.replace(/\s+/g, "").toLowerCase() === normalizedTracking
    )?.fulfillmentId;
  };

  // eBay'de kabul edilmiş takip numarasını yeniden göndermeden bul.
  const existingId = await findExisting();
  if (existingId) return existingId;

  const location = await client.postForLocation(
    path,
    {
      lineItems: [{ lineItemId }],
      shippingCarrierCode: carrier,
      trackingNumber,
    }
  );

  const fulfillmentId = location?.split("?")[0].replace(/\/+$/, "").split("/").pop();
  const decodedId = fulfillmentId ? decodeURIComponent(fulfillmentId) : undefined;
  if (decodedId) return decodedId;

  const recoveredId = await findExisting();
  if (!recoveredId) {
    throw new Error(
      `eBay shipping fulfillment oluşturuldu ama fulfillmentId dönmedi: order=${orderId}`
    );
  }
  return recoveredId;
}
