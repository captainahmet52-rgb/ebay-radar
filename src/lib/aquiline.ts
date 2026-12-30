import { z } from "zod";

const BASE = "https://aquiline-tracking.com/app/api/integration";
const Reply = z.object({ success: z.boolean().optional(), message: z.string().optional(), code: z.string().optional() }).passthrough();
const HtmlReply = z.object({ outcome: z.string(), trackingUpdateStatus: z.string(), problemCode: z.string().optional() }).passthrough();

export class AquilineError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message.slice(0, 200));
    this.name = "AquilineError";
  }
}

export function isAquilineEnabled(): boolean { return Boolean(process.env.AQUILINE_API_TOKEN); }

async function call(path: string, method = "GET", body?: unknown) {
  const token = process.env.AQUILINE_API_TOKEN;
  if (!token) throw new AquilineError(503, "disabled", "Aquiline kapalı");
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(20_000),
  });
  const raw = await response.json().catch(() => ({}));
  const parsed = Reply.safeParse(raw);
  if (!response.ok || !parsed.success || parsed.data.success === false) {
    const data = parsed.success ? parsed.data : {};
    const message = data.message ?? "Aquiline isteği başarısız";
    throw new AquilineError(response.status, data.code ?? "api_error", token ? message.replaceAll(token, "***") : message);
  }
  return raw;
}

export async function ensureProfile(input: { profileId: string; label: string; storeAddress: Record<string, string> }) {
  const id = encodeURIComponent(input.profileId);
  try { await call(`/v1/profiles/${id}`); }
  catch (err) {
    if (!(err instanceof AquilineError) || err.status !== 404) throw err;
    await call("/v1/profiles", "POST", { accountOrigin: "amazon", profileId: input.profileId, label: input.label, marketplaceHost: "www.amazon.com", storeAddress: input.storeAddress });
  }
}

export async function upsertOrder(profileId: string, order: { marketplaceOrderId: string; trackingUrl: string; productId?: string; sourceTracking: "Amazon"; status: "Shipping" }) {
  return call(`/v1/profiles/${encodeURIComponent(profileId)}/orders/upsert`, "POST", { orders: [order] });
}

export async function assignTracking(profileId: string, orderId: string, input: { trackingUrl: string; retailer: "amazon-us"; marketplaceHost: "www.amazon.com"; sourceTracking: "Amazon"; shippingAddress: { city: string; state: string; zip_code: string; country: string } }): Promise<string> {
  const result = await call(`/v1/profiles/${encodeURIComponent(profileId)}/orders/${encodeURIComponent(orderId)}/assign`, "POST", input);
  const number = z.object({ aquiline: z.string() }).safeParse(result);
  if (!number.success || !/^AQ[A-Z0-9]{8,30}$/.test(number.data.aquiline)) throw new AquilineError(502, "invalid_number", "Aquiline geçerli takip numarası döndürmedi");
  return number.data.aquiline;
}

export async function uploadTrackingHtml(profileId: string, orderId: string, input: { trackingUrl: string; html: string }) {
  const result = await call(`/v1/profiles/${encodeURIComponent(profileId)}/orders/${encodeURIComponent(orderId)}/tracking-html`, "POST", input);
  const parsed = HtmlReply.safeParse(result);
  if (!parsed.success) throw new AquilineError(502, "invalid_response", "Aquiline yanıtı geçersiz");
  return parsed.data;
}

export function isAquilinePageDue(input: { ebayFulfillmentId: string | null; aquilineUploadedAt: Date | null; deliveredAt: Date | null }, now = new Date()): boolean {
  if (!input.ebayFulfillmentId || !input.aquilineUploadedAt) return true;
  if (input.deliveredAt) return input.aquilineUploadedAt < input.deliveredAt;
  return now.getTime() - input.aquilineUploadedAt.getTime() >= 10 * 60 * 60 * 1000;
}
