// Alıcıya otomatik sipariş mesajları — saf kurallar (doğrulama, doldurma, uygunluk).
import { FORBIDDEN_IN_REPLY } from "@/lib/ebay/buyer-messages";

export const ORDER_MESSAGE_KINDS = ["thanks", "shipped", "delivered"] as const;
export type OrderMessageKind = (typeof ORDER_MESSAGE_KINDS)[number];

/** since: açılma anı (ISO); null = kapalı. Yalnız bu andan sonraki olaylara mesaj gider. */
export interface OrderMessageSetting {
  since: string | null;
  text: string;
}
export type OrderMessageSettings = Record<OrderMessageKind, OrderMessageSetting>;

export const ORDER_MESSAGE_MAX = 1500;
export const EBAY_BODY_MAX = 2000;
export const ORDER_MESSAGE_MAX_ATTEMPTS = 3;
const DAY_MS = 24 * 60 * 60 * 1000;
const WINDOW_DAYS: Record<OrderMessageKind, number> = { thanks: 3, shipped: 3, delivered: 7 };
const DELIVERED_ORDER_DAYS = 30;
const PLACEHOLDERS = ["item", "tracking", "carrier"];

export const ORDER_MESSAGE_SUBJECTS: Record<OrderMessageKind, string> = {
  thanks: "Thank you for your order",
  shipped: "Your order has shipped",
  delivered: "Your order was delivered",
};

export const DEFAULT_ORDER_MESSAGES: Record<OrderMessageKind, string> = {
  thanks:
    "Hello, thank you for your order of {item}. We are preparing it now and will add the tracking number to eBay once it ships. If you have any questions, just reply to this message.",
  shipped:
    "Hello, your order of {item} has shipped. Carrier: {carrier}, tracking number: {tracking}. If you have any questions, just reply to this message.",
  delivered:
    "Hello, the tracking shows that your order of {item} has been delivered. We hope everything is fine. If there is any problem, please reply to this message and we will help.",
};

export function parseOrderMessageSettings(raw: unknown): OrderMessageSettings {
  const obj = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return Object.fromEntries(
    ORDER_MESSAGE_KINDS.map((kind) => {
      const v = (obj[kind] ?? {}) as { since?: unknown; text?: unknown };
      const since = typeof v.since === "string" && !Number.isNaN(Date.parse(v.since)) ? v.since : null;
      const text = typeof v.text === "string" && v.text.trim() ? v.text : DEFAULT_ORDER_MESSAGES[kind];
      return [kind, { since, text }];
    })
  ) as OrderMessageSettings;
}

/** Şablon doğrulaması; sorun yoksa null. Yasak denetimi doldurulmuş metinde değil ŞABLONDA yapılır. */
export function orderMessageProblem(text: string): string | null {
  const t = text.trim();
  if (!t) return "Mesaj boş olamaz.";
  if (t.length > ORDER_MESSAGE_MAX) return `Mesaj en çok ${ORDER_MESSAGE_MAX} karakter olabilir.`;
  if (/<[a-z/!]|&#?[a-z0-9]+;/i.test(t)) return "HTML kullanma, düz yazı yaz.";
  const unknown = [...t.matchAll(/\{([^{}]*)\}/g)].find((m) => !PLACEHOLDERS.includes(m[1]));
  if (unknown) return `Bilinmeyen alan: ${unknown[0]}. Yalnız {item}, {tracking}, {carrier} kullanılır.`;
  if (FORBIDDEN_IN_REPLY.test(t)) {
    return "Link, e-posta, telefon, Amazon adı, indirim ya da garanti sözü yazılamaz.";
  }
  return null;
}

/** Aç/kapat ve metin değişikliği. Kapalıyken açılırsa since = şimdi; yalnız metin değişirse since aynı kalır. */
export function applyOrderMessagePatch(
  current: OrderMessageSetting,
  patch: { enabled?: boolean; text?: string },
  now: Date
): OrderMessageSetting {
  let since = current.since;
  if (patch.enabled === false) since = null;
  if (patch.enabled === true && !since) since = now.toISOString();
  return { since, text: patch.text?.trim() ?? current.text };
}

export function fillOrderMessage(
  template: string,
  values: { item: string; tracking?: string | null; carrier?: string | null }
): string {
  // Tedarikçi adı kargo firmasından sızmasın
  const carrier =
    !values.carrier || /amazon/i.test(values.carrier) ? "the carrier" : values.carrier.toUpperCase();
  const fill = (item: string) =>
    template.trim().replace(/\{(item|tracking|carrier)\}/g, (_, key: string) =>
      key === "item" ? item : key === "carrier" ? carrier : values.tracking ?? ""
    );
  let item = values.item;
  let body = fill(item);
  while (body.length > EBAY_BODY_MAX && item.length > 0) {
    item = item.slice(0, Math.max(0, item.length - (body.length - EBAY_BODY_MAX)));
    body = fill(item);
  }
  return body.slice(0, EBAY_BODY_MAX);
}

/** Mesaj türünün uygun siparişleri (Prisma where parçası): since'ten sonra VE son N gün. */
export function orderMessageWhere(kind: OrderMessageKind, since: string, now: Date) {
  const from = new Date(Math.max(Date.parse(since), now.getTime() - WINDOW_DAYS[kind] * DAY_MS));
  const notCancelled = { fulfillmentStatus: { not: "cancelled" } };
  if (kind === "thanks") {
    return { createdAt: { gte: from }, fulfillmentStatus: { in: ["verified", "fulfilled"] } };
  }
  if (kind === "shipped") {
    return { shippedAt: { gte: from }, trackingNumber: { not: null }, ...notCancelled };
  }
  // deliveredAt eklentinin İLK gördüğü an: eski siparişe bugün yazılabilir, sipariş tarihi de sınırlanır
  const createdFrom = new Date(Math.max(Date.parse(since), now.getTime() - DELIVERED_ORDER_DAYS * DAY_MS));
  return { deliveredAt: { gte: from }, createdAt: { gte: createdFrom }, ...notCancelled };
}
