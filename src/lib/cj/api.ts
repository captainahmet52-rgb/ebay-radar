// CJ Dropshipping uç noktaları (ürün, stok, kargo, sourcing).
// Alan adları CJ belgeleriyle birebir: https://developers.cjdropshipping.com/en/api/api2/api/product.html
import { cjRequest } from "./client";
import type { FreightOption } from "./logic";

export interface CjVariantDetail {
  vid: string;
  variantSku: string | null;
  variantNameEn: string | null;
  /** null = CJ fiyat vermedi/okunamadı — ASLA 0 sayılmaz (maliyetsiz ürün = zararına satış) */
  variantSellPrice: number | null;
  variantWeight: number | null; // gram
}

export interface CjProductDetail {
  pid: string;
  productNameEn: string | null;
  bigImage: string | null;
  sellPrice: number | null;
  variants: CjVariantDetail[];
}

interface RawProductDetail {
  pid?: string;
  productNameEn?: string;
  bigImage?: string;
  sellPrice?: number | string;
  variants?: Array<{
    vid?: string;
    variantSku?: string;
    variantNameEn?: string;
    variantSellPrice?: number | string;
    variantWeight?: number | string;
  }>;
}

function num(v: unknown): number | null {
  const n = typeof v === "string" ? parseFloat(v) : Number(v);
  return Number.isFinite(n) ? n : null;
}

function positive(n: number | null): number | null {
  return n !== null && n > 0 ? n : null;
}

/** 1.5 Product Details — varyantlar ve fiyatları. */
export async function getCjProductDetail(pid: string): Promise<CjProductDetail> {
  const d = await cjRequest<RawProductDetail>("GET", "/product/query", { query: { pid } });
  return {
    pid: d?.pid ?? pid,
    productNameEn: d?.productNameEn ?? null,
    bigImage: d?.bigImage ?? null,
    sellPrice: num(d?.sellPrice),
    variants: (d?.variants ?? [])
      .filter((v): v is typeof v & { vid: string } => typeof v.vid === "string")
      .map((v) => ({
        vid: v.vid,
        variantSku: v.variantSku ?? null,
        variantNameEn: v.variantNameEn ?? null,
        variantSellPrice: positive(num(v.variantSellPrice)),
        variantWeight: num(v.variantWeight),
      })),
  };
}

export interface CjInventoryByPid {
  variantInventories?: Array<{
    vid?: string;
    inventory?: Array<{ countryCode?: string; totalInventory?: number }>;
  }>;
}

/** 3.3 Query inventory by product ID — depo (ülke) bazında varyant stoğu. */
export async function getCjInventoryByPid(pid: string): Promise<CjInventoryByPid> {
  return cjRequest<CjInventoryByPid>("GET", "/product/stock/getInventoryByPid", { query: { pid } });
}

/** 1.1 Freight Calculation — çıkış deposundan hedefe kargo seçenekleri (USD). */
export async function getCjFreightOptions(params: {
  vid: string;
  fromCountryCode: string;
  toCountryCode: string;
  quantity?: number;
}): Promise<FreightOption[]> {
  const data = await cjRequest<FreightOption[]>("POST", "/logistic/freightCalculate", {
    body: {
      startCountryCode: params.fromCountryCode,
      endCountryCode: params.toCountryCode,
      products: [{ quantity: params.quantity ?? 1, vid: params.vid }],
    },
  });
  return Array.isArray(data) ? data : [];
}

/** 5.1 Create Sourcing — CJ ekibine "bu ürünü bul" talebi (sonuç 1-3 gün). */
export async function createCjSourcing(params: {
  productName: string;
  productImage: string;
  productUrl: string;
  priceUsd?: number;
  thirdProductId?: string;
}): Promise<string> {
  const data = await cjRequest<{ cjSourcingId?: string | number }>("POST", "/product/sourcing/create", {
    // Yanıt kaybolursa tekrar deneme CJ'de çift talep açar (kotayı da yer)
    idempotent: false,
    body: {
      productName: params.productName.slice(0, 200),
      productImage: params.productImage,
      productUrl: params.productUrl,
      thirdProductId: params.thirdProductId,
      price: params.priceUsd,
      // Benzer ürün KABUL ETME: başka ürün gelirse müşteriye yanlış ürün gider
      acceptSimilar: 0,
    },
  });
  if (data?.cjSourcingId === undefined || data?.cjSourcingId === null) {
    throw new Error("CJ sourcing id dönmedi");
  }
  return String(data.cjSourcingId);
}

export interface CjSourcingRecord {
  sourceId: string;
  sourceStatus: string | null;
  cjProductId: string | null;
  cjVariantSku: string | null;
  failReasonStr: string | null;
}

/** 5.3 Query Sourcing List — en fazla 100 id. Hiçbiri bulunamazsa CJ hata döner (fırlatır). */
export async function queryCjSourcingList(sourceIds: string[]): Promise<CjSourcingRecord[]> {
  if (sourceIds.length === 0) return [];
  const data = await cjRequest<Array<Record<string, unknown>>>("GET", "/product/sourcing/queryList", {
    query: { sourceIds: sourceIds.slice(0, 100) },
  });
  return (Array.isArray(data) ? data : []).map((r) => ({
    sourceId: String(r.sourceId ?? ""),
    sourceStatus: r.sourceStatus === undefined || r.sourceStatus === null ? null : String(r.sourceStatus),
    cjProductId: r.cjProductId ? String(r.cjProductId) : null,
    cjVariantSku: r.cjVariantSku ? String(r.cjVariantSku) : null,
    failReasonStr: r.failReasonStr ? String(r.failReasonStr) : null,
  }));
}

/** 2.1 Get Balance — sahibin CJ cüzdanı (USD). */
export async function getCjBalance(): Promise<{ amountUsd: number }> {
  const data = await cjRequest<{ amount?: number | string }>("GET", "/shopping/pay/getBalance");
  return { amountUsd: num(data?.amount) ?? 0 };
}
