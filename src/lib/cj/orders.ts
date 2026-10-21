// CJ sipariş uç noktaları (oluştur / öde / sorgula / sil).
// Docs: https://developers.cjdropshipping.com/en/api/api2/api/shopping.html
//
// GÜVENLİK: oluşturma ve ödeme `idempotent: false` — yanıt kaybolursa körlemesine
// tekrar denenmez (çift sipariş/çift ödeme). Belirsiz durumda sipariş KENDİ
// numaramızla (getOrderDetail özel numarayı da kabul eder) sorgulanıp teyit edilir.
import { cjRequest, CjApiError } from "./client";
import type { CjShippingFields } from "./fulfillment-logic";

/** Sandbox: CJ_SANDBOX=true iken siparişler gerçek ödeme olmadan test edilir. */
export function isCjSandbox(): boolean {
  return process.env.CJ_SANDBOX === "true";
}

function num(v: unknown): number | null {
  const n = typeof v === "string" ? parseFloat(v) : Number(v);
  return Number.isFinite(n) ? n : null;
}

export interface CreatedCjOrder {
  orderId: string;
  orderAmountUsd: number;
  orderStatus: string | null;
}

/** 1.1 Create Order V2 — payType=3: yalnız oluştur (ödeme ayrı adımda, tutar öğrenildikten sonra). */
export async function createCjOrder(params: {
  orderNumber: string;
  address: CjShippingFields;
  fromCountryCode: string;
  logisticName: string;
  products: Array<{ vid: string; quantity: number; storeLineItemId: string | null }>;
  storeOrderTimeSec?: number;
}): Promise<CreatedCjOrder> {
  const a = params.address;
  const data = await cjRequest<Record<string, unknown>>("POST", "/shopping/order/createOrderV2", {
    idempotent: false,
    body: {
      orderNumber: params.orderNumber,
      shippingCustomerName: a.shippingCustomerName,
      shippingAddress: a.shippingAddress,
      shippingAddress2: a.shippingAddress2 ?? undefined,
      shippingCity: a.shippingCity,
      shippingProvince: a.shippingProvince,
      shippingZip: a.shippingZip,
      shippingCountryCode: a.shippingCountryCode,
      shippingCountry: a.shippingCountry,
      shippingPhone: a.shippingPhone ?? undefined,
      email: a.email ?? undefined,
      fromCountryCode: params.fromCountryCode,
      logisticName: params.logisticName,
      payType: 3,
      isSandbox: isCjSandbox() ? 1 : 0,
      platform: "shopify",
      storeOrderTime: params.storeOrderTimeSec,
      products: params.products.map((p) => ({
        vid: p.vid,
        quantity: p.quantity,
        storeLineItemId: p.storeLineItemId ?? undefined,
      })),
    },
  });
  const orderId = data?.orderId ? String(data.orderId) : null;
  // actualPayment: indirimler düşülmüş ödenecek tutar; yoksa orderAmount
  const amount = num(data?.actualPayment) ?? num(data?.orderAmount);
  if (!orderId || amount === null) {
    throw new CjApiError("CJ sipariş yanıtında orderId/tutar yok", null, null);
  }
  return { orderId, orderAmountUsd: amount, orderStatus: data?.orderStatus ? String(data.orderStatus) : null };
}

/** 2.2 Pay Balance — sahibin CJ cüzdanından öder. */
export async function payCjOrder(orderId: string): Promise<void> {
  await cjRequest<null>("POST", "/shopping/pay/payBalance", { idempotent: false, body: { orderId } });
}

export interface CjOrderDetail {
  orderId: string | null;
  orderNum: string | null;
  orderStatus: string | null;
  orderAmountUsd: number | null;
  trackNumber: string | null;
  logisticName: string | null;
  trackingUrl: string | null;
}

/** 1.7 Query Order — CJ id YA DA kendi sipariş numaramızla. Bulunamazsa null. */
export async function getCjOrderDetail(orderIdOrNumber: string): Promise<CjOrderDetail | null> {
  try {
    const d = await cjRequest<Record<string, unknown> | null>("GET", "/shopping/order/getOrderDetail", {
      query: { orderId: orderIdOrNumber },
    });
    if (!d) return null;
    const str = (v: unknown) => (v === undefined || v === null || v === "" ? null : String(v));
    return {
      orderId: str(d.orderId),
      orderNum: str(d.orderNum),
      orderStatus: str(d.orderStatus),
      // createCjOrder ile AYNI alan: satıcıdan tahsil = sahibin ödediği
      orderAmountUsd: num(d.actualPayment) ?? num(d.orderAmount),
      trackNumber: str(d.trackNumber),
      logisticName: str(d.logisticName) ?? str(d.trackingProvider),
      trackingUrl: str(d.trackingUrl),
    };
  } catch (err) {
    // "Sipariş yok" bir iş sonucudur, hata değil; diğer hatalar yukarı
    if (err instanceof CjApiError && /not exist|not found|no order/i.test(err.message)) return null;
    throw err;
  }
}

/** 1.8 Order Delete — ödenmemiş siparişi siler (bakiye yetersizse geri almak için). */
export async function deleteCjOrder(orderId: string): Promise<void> {
  await cjRequest<unknown>("DELETE", "/shopping/order/deleteOrder", { query: { orderId } });
}
