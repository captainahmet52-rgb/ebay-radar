// Kargo firmaları — elle / eklentiden girilen takip numarasının eBay'e yüklenmesi için.
// eBay Fulfillment API shippingCarrierCode değerleri (büyük-küçük harf eBay'deki gibi).
//
// Aquiline: sahibin kararıyla listede (2026-12-03). NOT: eBay 8 Tem 2024'ten beri
// Aquiline numaralarını reddedebiliyor; reddederse hata panelde görünür.

export interface Carrier {
  key: string;
  label: string;
  ebayCode: string;
}

export const CARRIERS: Carrier[] = [
  { key: "usps", label: "USPS", ebayCode: "USPS" },
  { key: "ups", label: "UPS", ebayCode: "UPS" },
  { key: "fedex", label: "FedEx", ebayCode: "FedEx" },
  { key: "dhl", label: "DHL", ebayCode: "DHL" },
  { key: "ontrac", label: "OnTrac", ebayCode: "OnTrac" },
  { key: "amazon", label: "Amazon Logistics", ebayCode: "AMAZON" },
  { key: "aquiline", label: "Aquiline", ebayCode: "Aquiline" },
  { key: "royalmail", label: "Royal Mail", ebayCode: "RoyalMail" },
  { key: "evri", label: "Evri (Hermes UK)", ebayCode: "Hermes" },
  { key: "dpd", label: "DPD", ebayCode: "DPD" },
  { key: "auspost", label: "Australia Post", ebayCode: "AustraliaPost" },
  { key: "dhlde", label: "DHL Paket (DE)", ebayCode: "DHL" },
];

/** Serbest yazılmış kargo adını bilinen firmaya çevirir; bilinmiyorsa null (saf). */
export function findCarrier(input: string | null | undefined): Carrier | null {
  const n = (input ?? "").toLowerCase().replace(/[^a-z]/g, "");
  if (!n) return null;
  const direct = CARRIERS.find((c) => c.key === n || c.ebayCode.toLowerCase() === n || c.label.toLowerCase().replace(/[^a-z]/g, "") === n);
  if (direct) return direct;
  if (n.includes("usps") || n.includes("postalservice")) return CARRIERS[0];
  if (n.includes("fedex")) return CARRIERS[2];
  if (n.includes("ups")) return CARRIERS[1];
  if (n.includes("amazon") || n === "amzl") return CARRIERS.find((c) => c.key === "amazon") ?? null;
  if (n.includes("aquiline")) return CARRIERS.find((c) => c.key === "aquiline") ?? null;
  if (n.includes("dhl")) return CARRIERS[3];
  if (n.includes("royalmail")) return CARRIERS.find((c) => c.key === "royalmail") ?? null;
  if (n.includes("hermes") || n.includes("evri")) return CARRIERS.find((c) => c.key === "evri") ?? null;
  if (n.includes("australiapost") || n.includes("auspost")) return CARRIERS.find((c) => c.key === "auspost") ?? null;
  return null;
}

/**
 * Takip numarasının biçiminden kargo firmasını tahmin eder (saf). Emin değilse null —
 * yanlış firmayla eBay'e yüklemek alıcıyı yanıltır, o yüzden tahmin zorlanmaz.
 */
export function guessCarrierFromNumber(value: string): Carrier | null {
  const v = value.replace(/[\s-]+/g, "").toUpperCase();
  const byKey = (k: string) => CARRIERS.find((c) => c.key === k) ?? null;
  if (/^TBA\d{9,}$/.test(v)) return byKey("amazon");
  if (/^1Z[0-9A-Z]{16}$/.test(v)) return byKey("ups");
  if (/^(9[1-5]\d{18,24}|\d{20}|\d{22}|[A-Z]{2}\d{9}US)$/.test(v)) return byKey("usps");
  if (/^(\d{12}|\d{15})$/.test(v)) return byKey("fedex");
  return null;
}

/** eBay'e olduğu gibi gönderilmeyen Amazon Logistics (TBA…) numarası mı? Önce Aquiline numarası alınmalı (saf). */
export function isAmazonTbaNumber(value: string): boolean {
  return /^TBA/i.test(value.replace(/[\s-]+/g, ""));
}

export const TBA_HOLD_MESSAGE =
  "Amazon kodu (TBA) kaydedildi ama eBay'e gönderilmedi. Aquiline numarasını Siparişler > Takip Gir'den gir.";

/** Takip numarası makul mu? (harf/rakam, 8–40 karakter) — saf. */
export function isPlausibleTrackingNumber(value: string): boolean {
  const v = value.replace(/\s+/g, "");
  return /^[A-Za-z0-9-]{8,40}$/.test(v);
}
