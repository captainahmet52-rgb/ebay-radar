// Shopify Admin GraphQL — otomatik sipariş için canlı sipariş okuma ve kargo bildirimi.
//
// GİZLİLİK: kargo adresi yalnız sipariş anında okunur ve doğrudan tedarikçiye (CJ)
// iletilir; veritabanına YAZILMAZ (bkz. orders.ts gizlilik kararı). Bu alanlar
// Shopify'da "protected customer data" — Partner Dashboard'da veri kullanımı
// beyan edilmeli (geliştirme mağazasında beyan yeterli, App Store'da inceleme).
import { shopifyGraphql } from "./client";
import type { ShopifyShippingAddress } from "@/lib/cj/fulfillment-logic";

export interface OrderForFulfillment {
  cancelled: boolean;
  /** Shopify test siparişi (geliştirme mağazası / bogus gateway) — gerçek para harcanmaz */
  test: boolean;
  /** 50'den fazla kalem — kısmi sipariş verilmesin */
  hasMoreLineItems: boolean;
  /** Müşterinin ürün + kargo için ödediği (indirimli, vergisiz) tutar */
  revenue: { amount: number; currency: string } | null;
  financialStatus: string | null;
  fulfillmentStatus: string | null;
  email: string | null;
  shippingAddress: ShopifyShippingAddress | null;
  lineItems: Array<{ id: string; quantity: number; productId: string | null }>;
}

export async function fetchOrderForFulfillment(
  shopDomain: string,
  accessToken: string,
  orderGid: string
): Promise<OrderForFulfillment | null> {
  const data = await shopifyGraphql<{
    order: {
      cancelledAt: string | null;
      test: boolean;
      currentSubtotalPriceSet: { shopMoney: { amount: string; currencyCode: string } } | null;
      totalShippingPriceSet: { shopMoney: { amount: string } } | null;
      displayFinancialStatus: string | null;
      displayFulfillmentStatus: string | null;
      email: string | null;
      shippingAddress: ShopifyShippingAddress | null;
      lineItems: {
        pageInfo: { hasNextPage: boolean };
        edges: Array<{ node: { id: string; currentQuantity: number; product: { id: string } | null } }>;
      };
    } | null;
  }>(
    shopDomain,
    accessToken,
    `query OrderForFulfillment($id: ID!) {
      order(id: $id) {
        cancelledAt
        test
        currentSubtotalPriceSet { shopMoney { amount currencyCode } }
        totalShippingPriceSet { shopMoney { amount } }
        displayFinancialStatus
        displayFulfillmentStatus
        email
        shippingAddress { name address1 address2 city province provinceCode zip country countryCodeV2 phone }
        lineItems(first: 50) { pageInfo { hasNextPage } edges { node { id currentQuantity product { id } } } }
      }
    }`,
    { id: orderGid }
  );
  const o = data.order;
  if (!o) return null;
  return {
    cancelled: Boolean(o.cancelledAt),
    test: o.test,
    hasMoreLineItems: o.lineItems.pageInfo.hasNextPage,
    revenue: o.currentSubtotalPriceSet
      ? {
          amount:
            (parseFloat(o.currentSubtotalPriceSet.shopMoney.amount) || 0) +
            (parseFloat(o.totalShippingPriceSet?.shopMoney.amount ?? "0") || 0),
          currency: o.currentSubtotalPriceSet.shopMoney.currencyCode,
        }
      : null,
    financialStatus: o.displayFinancialStatus,
    fulfillmentStatus: o.displayFulfillmentStatus,
    email: o.email,
    shippingAddress: o.shippingAddress,
    // currentQuantity: sipariş düzenlemesiyle çıkarılan/azaltılan kalemler dahil EDİLMEZ
    lineItems: o.lineItems.edges
      .filter((e) => e.node.currentQuantity > 0)
      .map((e) => ({
        id: e.node.id,
        quantity: e.node.currentQuantity,
        productId: e.node.product?.id ?? null,
      })),
  };
}

interface UserError {
  field?: string[] | null;
  message: string;
}

/**
 * Siparişi kargo takip numarasıyla "gönderildi" yapar; müşteriye Shopify'ın kendi
 * kargo e-postası gider. Açık (OPEN / IN_PROGRESS) tüm fulfillment order'lar kapsanır.
 * Zaten gönderilmişse (açık fulfillment order yoksa) sessizce false döner.
 */
export async function fulfillOrderWithTracking(
  shopDomain: string,
  accessToken: string,
  orderGid: string,
  tracking: { number: string; company: string | null; url: string | null }
): Promise<boolean> {
  const fo = await shopifyGraphql<{
    order: { fulfillmentOrders: { nodes: Array<{ id: string; status: string }> } } | null;
  }>(
    shopDomain,
    accessToken,
    `query FulfillmentOrders($id: ID!) {
      order(id: $id) { fulfillmentOrders(first: 10) { nodes { id status } } }
    }`,
    { id: orderGid }
  );
  const open = (fo.order?.fulfillmentOrders.nodes ?? []).filter((n) => n.status === "OPEN" || n.status === "IN_PROGRESS");
  if (open.length === 0) return false;

  const data = await shopifyGraphql<{ fulfillmentCreate: { userErrors: UserError[] } }>(
    shopDomain,
    accessToken,
    `mutation FulfillWithTracking($fulfillment: FulfillmentInput!) {
      fulfillmentCreate(fulfillment: $fulfillment) {
        fulfillment { id status }
        userErrors { field message }
      }
    }`,
    {
      fulfillment: {
        notifyCustomer: true,
        lineItemsByFulfillmentOrder: open.map((n) => ({ fulfillmentOrderId: n.id })),
        trackingInfo: {
          number: tracking.number,
          ...(tracking.company ? { company: tracking.company } : {}),
          ...(tracking.url ? { url: tracking.url } : {}),
        },
      },
    }
  );
  const errors = data.fulfillmentCreate.userErrors;
  if (errors.length > 0) throw new Error(`fulfillmentCreate: ${errors.map((e) => e.message).join("; ")}`);
  return true;
}
