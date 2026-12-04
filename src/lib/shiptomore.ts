// Ship to More API (https://dev.shiptomore.com/docs) — platformun TEK kargo hesabı.
// Anahtar yalnız sunucuda (Coolify env): SHIPTOMORE_CLIENT_ID / SHIPTOMORE_CLIENT_SECRET.
// Etsy alıcı e-postası/telefonu çoğu zaman gelmez; kargo firması zorunlu istediği için
// boşsa SHIPTOMORE_FALLBACK_EMAIL / SHIPTOMORE_FALLBACK_PHONE kullanılır.

import type { ShippingAddress } from "@/lib/etsy/order-parse";

const BASE_URL = "https://dev.shiptomore.com";
const TIMEOUT_MS = 30_000;

export class ShipToMoreError extends Error {
  constructor(
    message: string,
    /** true: istek kesin reddedildi (gönderi OLUŞMADI) — para iade edilebilir */
    readonly rejected: boolean
  ) {
    super(message);
    this.name = "ShipToMoreError";
  }
}

export function isShipToMoreConfigured(): boolean {
  return Boolean(process.env.SHIPTOMORE_CLIENT_ID && process.env.SHIPTOMORE_CLIENT_SECRET);
}

export interface Parcel {
  weightKg: number;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
}

export interface PriceOption {
  provider: string;
  service: string;
  price: number;
  currency: string;
}

export interface ShipmentInput {
  reference: string;
  option: Pick<PriceOption, "provider" | "service">;
  address: ShippingAddress;
  parcel: Parcel;
  /** İngilizce ürün açıklaması (gümrük) */
  description: string;
  valueUsd: number;
  quantity: number;
  sku: string;
  fallbackEmail: string;
  fallbackPhone: string;
}

/** Fiyat seçenekleri: geçerli olanlar, ucuzdan pahalıya. */
export function readPriceOptions(body: unknown): PriceOption[] {
  const data = (body as { data?: unknown })?.data;
  if (!Array.isArray(data)) return [];
  return data
    .map((o: Record<string, unknown>) => ({
      provider: String(o.provider_slug ?? ""),
      service: String(o.service_slug ?? ""),
      price: Number(o.price),
      currency: String(o.currency ?? "").toUpperCase(),
    }))
    .filter((o) => o.provider && o.service && Number.isFinite(o.price) && o.price > 0 && /^[A-Z]{3}$/.test(o.currency))
    .sort((a, b) => a.price - b.price);
}

/** Ship to More "create shipment" gövdesi (saf; test edilir). */
export function buildShipmentRequest(input: ShipmentInput): Record<string, unknown> {
  const a = input.address;
  const isEu = EU_COUNTRIES.has(a.country);
  return {
    provider_slug: input.option.provider,
    service_slug: input.option.service,
    receiver_country_code: a.country,
    receiver_name: a.name.slice(0, 80),
    receiver_phone: a.phone || input.fallbackPhone,
    receiver_email: a.email || input.fallbackEmail,
    receiver_street: a.street.slice(0, 120),
    receiver_street2: a.street2 ? a.street2.slice(0, 120) : null,
    receiver_city: a.city,
    receiver_zip: a.zip,
    receiver_state_code: a.state,
    shipment_type: "retail",
    package_type: "custom",
    customer_reference: input.reference,
    parcels: [
      {
        weight: input.parcel.weightKg,
        length: input.parcel.lengthCm,
        width: input.parcel.widthCm,
        height: input.parcel.heightCm,
        qty: 1,
      },
    ],
    product_lines: [
      {
        description: input.description.slice(0, 120),
        qty: input.quantity,
        unit_price: Math.max(1, Math.round((input.valueUsd / Math.max(1, input.quantity)) * 100) / 100),
        origin_country_code: "TR",
        // AB alıcılarında SKU + üretici kodu zorunlu
        sku: isEu ? input.sku.slice(0, 70) : null,
        manufacturer_code: isEu ? "HANDMADE-TR" : null,
      },
    ],
    include_labels: true,
    label_format: "a4",
  };
}

const EU_COUNTRIES = new Set([
  "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV",
  "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE",
]);

async function call(path: string, init: RequestInit): Promise<unknown> {
  const id = process.env.SHIPTOMORE_CLIENT_ID;
  const secret = process.env.SHIPTOMORE_CLIENT_SECRET;
  if (!id || !secret) throw new ShipToMoreError("Kargo sistemi henüz bağlanmadı", true);
  let res: Response;
  try {
    res = await fetch(`${BASE_URL}${path}`, {
      ...init,
      headers: {
        Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    // Zaman aşımı/ağ: gönderi oluşmuş olabilir → "reddedildi" sayılmaz
    throw new ShipToMoreError(`Kargo sistemine ulaşılamadı: ${(err as Error).message}`, false);
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const detail = JSON.stringify((body as { detail?: unknown })?.detail ?? body ?? "").slice(0, 300);
    // 4xx = istek reddedildi (oluşmadı); 5xx = belirsiz
    throw new ShipToMoreError(`Kargo sistemi hatası (${res.status}): ${detail}`, res.status >= 400 && res.status < 500);
  }
  return body;
}

export async function quotePrices(country: string, parcel: Parcel): Promise<PriceOption[]> {
  const body = await call("/v1/prices/calculate", {
    method: "POST",
    body: JSON.stringify({
      country_code: country,
      package_type: "custom",
      parcels: [{ weight: parcel.weightKg, length: parcel.lengthCm, width: parcel.widthCm, height: parcel.heightCm, qty: 1 }],
    }),
  });
  return readPriceOptions(body);
}

export interface CreatedShipment {
  id: string;
  trackingNumber: string | null;
  labelPdf: Buffer | null;
  carrier: string;
}

export async function createShipment(input: ShipmentInput): Promise<CreatedShipment> {
  const body = (await call("/v1/shipments", { method: "POST", body: JSON.stringify(buildShipmentRequest(input)) })) as {
    id?: string;
    tracking_numbers?: string[];
    labels?: { data?: string; format?: string } | null;
  };
  if (!body?.id) throw new ShipToMoreError("Kargo sistemi gönderi numarası döndürmedi", false);
  const label = body.labels?.data ? Buffer.from(body.labels.data, "base64") : null;
  return {
    id: String(body.id),
    trackingNumber: body.tracking_numbers?.find((t) => typeof t === "string" && t.trim())?.trim() ?? null,
    labelPdf: label && label.length > 0 ? label : null,
    carrier: `${input.option.provider} · ${input.option.service}`,
  };
}

/** Etiket sonradan (oluşturma anında gelmediyse). */
export async function fetchLabel(shipmentId: string): Promise<Buffer | null> {
  const body = (await call(`/v1/shipments/${encodeURIComponent(shipmentId)}/labels`, { method: "GET" })) as { data?: string };
  return body?.data ? Buffer.from(body.data, "base64") : null;
}

/** Gönderiyi iptal (yalnız henüz depoya ulaşmadıysa olur). */
export async function cancelShipment(shipmentId: string): Promise<void> {
  await call(`/v1/shipments/${encodeURIComponent(shipmentId)}`, { method: "DELETE" });
}
