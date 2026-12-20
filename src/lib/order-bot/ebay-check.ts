// Sipariş botu: satın almadan hemen önce eBay'den canlı okunan siparişin karar fonksiyonu (saf).
//   ok   → alınabilir (adres de döner)
//   wait → ödeme henüz yok: sırada kalır, bu tur atlanır
//   hand → bot ALMAZ; Kaptan'a "elle ver/kontrol et" olarak düşer (neden Türkçe)
// Şüphede hep "hand": para tarafında fail-closed.

import type { EbayShipTo } from "@/lib/ebay/fulfillment";

export interface PurchaseOrderView {
  paymentStatus?: string;
  cancelState?: string;
  fulfillmentStatus?: string;
  /** Siparişteki kalem sayısı (okunabilen/okunamayan hepsi) */
  lineItemCount: number;
  lineItems: Array<{ legacyItemId?: string; quantity?: number }>;
  shipTo?: EbayShipTo;
}

export interface ShipToFields {
  name: string;
  line1: string;
  line2: string | null;
  city: string | null;
  state: string | null;
  zip: string;
  country: string | null;
  phone: string | null;
}

export type EbayCheck = { kind: "ok" } | { kind: "wait"; reason: string } | { kind: "hand"; reason: string };

const hand = (reason: string): EbayCheck => ({ kind: "hand", reason });

export function decideEbayOrder(view: PurchaseOrderView, ctx: { listingId: string | null }): EbayCheck {
  // eBay iptal alanı hiç yoksa iptal yok demektir
  const cancel = view.cancelState ?? "NONE_REQUESTED";
  if (cancel === "CANCEL_REQUESTED") return hand("Müşteri iptal istemiş — satın alma, elle bak");
  if (cancel !== "NONE_REQUESTED") return hand("Sipariş eBay'de iptal edilmiş — satın alma");

  const pay = view.paymentStatus;
  if (pay === "FAILED") return hand("eBay ödemesi başarısız — satın alma");
  if (pay === "FULLY_REFUNDED" || pay === "PARTIALLY_REFUNDED") return hand("Müşteriye iade yapılmış — satın alma, elle bak");
  if (pay !== "PAID" && pay !== "PENDING") return hand("eBay ödeme durumu okunamadı — elle ver");

  if (view.fulfillmentStatus !== "NOT_STARTED") return hand("eBay'de sipariş zaten kargolanmış ya da işlemde — elle bak");

  if (view.lineItemCount !== 1 || view.lineItems.length !== 1) return hand("Siparişte birden fazla ürün var ya da okunamadı — elle ver");
  const line = view.lineItems[0];
  if (!Number.isInteger(line.quantity)) return hand("Sipariş adedi okunamadı — elle ver");
  if (line.quantity !== 1) return hand(`Müşteri ${line.quantity} adet almış — elle ver`);
  if (ctx.listingId && line.legacyItemId && line.legacyItemId !== ctx.listingId) return hand("Sipariş başka bir ilana ait görünüyor — elle bak");

  if (pay === "PENDING") return { kind: "wait", reason: "Ödeme henüz tamamlanmadı" };

  const s = view.shipTo;
  if (!s?.name?.trim() || !s.line1?.trim() || !s.zip?.trim() || !s.country?.trim()) return hand("eBay teslimat adresi eksik — elle ver");
  return { kind: "ok" };
}

const norm = (v: string | null | undefined) => (v ?? "").replace(/\s+/g, " ").trim().toLowerCase();

/**
 * eBay'deki adres DB'dekinden farklıysa eBay'dekini esas alır (müşteri güncellemiş olabilir).
 * Adres alanları TAMAMEN eBay'den gelir (eBay'de olmayan line2/şehir/eyalet null: eski daire no yeni adrese yapışmaz);
 * yalnız telefon eBay'de yoksa DB'den kalır. Zorunlu alanlar decideEbayOrder'da doğrulanmış olmalı.
 */
export function mergeShipTo(db: ShipToFields, ebay: EbayShipTo): { shipTo: ShipToFields; changed: boolean } {
  const val = (e: string | undefined) => e?.trim() || null;
  const shipTo: ShipToFields = {
    name: val(ebay.name) ?? "",
    line1: val(ebay.line1) ?? "",
    line2: val(ebay.line2),
    city: val(ebay.city),
    state: val(ebay.state),
    zip: val(ebay.zip) ?? "",
    country: val(ebay.country),
    phone: val(ebay.phone) ?? db.phone,
  };
  const changed = (Object.keys(shipTo) as (keyof ShipToFields)[]).some((k) => norm(shipTo[k]) !== norm(db[k]));
  return { shipTo, changed };
}
