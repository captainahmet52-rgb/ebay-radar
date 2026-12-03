// TESLİM FOTOĞRAFI — saf yardımcılar (veritabanına / ağa dokunmaz, test edilir).
//
// Akış: eklenti (müşterinin ya da sipariş botunun) Amazon'da "teslim edildi" görünen
// siparişin takip sayfasını açar, kargocunun kapıda çektiği fotoğrafı bulup sunucuya
// yollar. Alıcı eBay'den "paket gelmedi" yazınca sistem bu fotoğrafı eBay mesajıyla
// alıcıya gönderir. Ayrıntı: src/lib/delivery-photo/service.ts

export const MAX_PHOTO_TRIES = 3;
export const MAX_PHOTO_TASKS_PER_SCAN = 5;
export const MAX_PHOTO_BYTES = 3 * 1024 * 1024;
/** Fotoğraf bu süreden eski siparişler için gönderilmez / sunulmaz. */
export const PHOTO_MAX_AGE_DAYS = 120;

/** Alıcı mesajı "paket gelmedi / nerede" mi? (EN + DE) */
export function isNotReceivedMessage(text: string): boolean {
  const t = text.toLowerCase().replace(/[’']/g, "'");
  return [
    /\b(not|never|haven't|have not|hasn't|has not|didn't|did not|still not|still haven't)\s+(yet\s+)?(been\s+)?(received|receive|arrived|arrive|got|get|gotten|come|came|delivered|shown up|show up)\b/,
    /\bwhere(?:'s| is)\s+(my|the)\s+(package|parcel|order|item|delivery)\b/,
    /\b(no|missing|lost|stolen)\s+(package|parcel|delivery)\b/,
    /\b(package|parcel|order|item)\s+(is\s+|was\s+)?(missing|lost|stolen|never came)\b/,
    /\bsays?\s+(it\s+was\s+|it's\s+|its\s+)?delivered\b.*\b(not|nothing|no)\b/,
    /\bnicht\s+(angekommen|erhalten|geliefert|zugestellt)\b/,
    /\b(paket|sendung)\s+(ist\s+)?(nicht da|verschwunden|verloren)\b/,
    /\bwo\s+(ist|bleibt)\s+(mein|meine|das|die)\s+(paket|sendung|bestellung)\b/,
  ].some((re) => re.test(t));
}

/** Sayfadan gelen kısa satırı mesaja koymadan önce temizler (tedarikçi adı sızmasın). */
export function safeLine(line: string | null | undefined, max = 120): string | null {
  if (!line) return null;
  const t = line.replace(/\s+/g, " ").trim();
  if (!t || /amazon|https?:|www\./i.test(t)) return null;
  return t.slice(0, max);
}

/** "Paket gelmedi" diyen alıcıya gidecek kalıp cevap (yapay zekâ yok, sabit metin). */
export function buildPhotoReply(
  language: "en" | "de",
  deliveredLine: string | null | undefined,
  location: string | null | undefined
): string {
  const when = safeLine(deliveredLine, 60);
  const where = safeLine(location);
  if (language === "de") {
    return [
      "Hallo, vielen Dank für Ihre Nachricht.",
      `Laut Versanddienstleister wurde Ihr Paket zugestellt${when ? ` (${when})` : ""}.`,
      ...(where ? [`Zustellhinweis: ${where}`] : []),
      "Im Anhang finden Sie das Foto, das der Zusteller bei der Übergabe aufgenommen hat.",
      "Bitte schauen Sie rund um den Ablageort, bei Nachbarn oder in der Poststelle Ihres Gebäudes nach.",
      "Falls Sie es dann immer noch nicht finden, melden Sie sich bitte – wir helfen Ihnen sofort weiter.",
    ].join(" ");
  }
  return [
    "Hello, thank you for reaching out.",
    `The carrier's records show your package was delivered${when ? ` (${when})` : ""}.`,
    ...(where ? [`Delivery note: ${where}`] : []),
    "We've attached the photo the driver took at drop-off.",
    "Could you please check around the delivery spot, with neighbors or your building's mail room?",
    "If you still can't find it, just let us know and we'll help you right away.",
  ].join(" ");
}

/**
 * INR vakasına yazılacak metin. Vaka mesajına görsel eklenemiyor; fotoğraf ayrıca
 * eBay mesajı olarak gider (photoSent) — gitmediyse metin fotoğraftan bahsetmez.
 */
export function buildInquiryReply(
  language: "en" | "de",
  deliveredLine: string | null | undefined,
  location: string | null | undefined,
  photoSent: boolean
): string {
  const when = safeLine(deliveredLine, 60);
  const where = safeLine(location);
  if (language === "de") {
    return [
      "Hallo, es tut uns leid, dass Sie Ihr Paket nicht finden können.",
      `Laut Versanddienstleister wurde es zugestellt${when ? ` (${when})` : ""}.`,
      ...(where ? [`Zustellhinweis: ${where}`] : []),
      ...(photoSent ? ["Das Zustellfoto des Fahrers haben wir Ihnen in Ihre eBay-Nachrichten geschickt."] : []),
      "Bitte schauen Sie rund um den Ablageort, bei Nachbarn oder in der Poststelle Ihres Gebäudes nach und antworten Sie uns hier – wir helfen Ihnen sofort weiter.",
    ].join(" ");
  }
  return [
    "Hello, we're sorry you can't find your package.",
    `The carrier's records show it was delivered${when ? ` (${when})` : ""}.`,
    ...(where ? [`Delivery note: ${where}`] : []),
    ...(photoSent ? ["We've sent the driver's delivery photo to your eBay messages."] : []),
    "Please check around the delivery spot, with neighbors or your building's mail room, and reply here — we'll help you right away.",
  ].join(" ");
}

/** "data:image/jpeg;base64,..." → JPEG baytları. Geçersizse null. */
export function decodeJpegDataUrl(dataUrl: string): Buffer | null {
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m) return null;
  const buf = Buffer.from(m[1], "base64");
  if (buf.length < 1024 || buf.length > MAX_PHOTO_BYTES) return null;
  // JPEG imzası: FF D8 FF
  if (buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) return null;
  return buf;
}

export interface ScannedDelivery {
  amazonOrderId: string;
  delivered?: boolean;
  trackingUrls?: string[];
}

export interface PhotoTask {
  orderId: string;
  amazonOrderId: string;
  trackingUrl: string;
}

/** Taranan Amazon siparişlerinden, fotoğrafı aranacak olanları seçer. */
export function pickPhotoTasks(
  scanned: ScannedDelivery[],
  orders: Array<{ id: string; amazonOrderId: string | null }>
): PhotoTask[] {
  const byAmazon = new Map<string, string>();
  for (const o of orders) if (o.amazonOrderId) byAmazon.set(o.amazonOrderId, o.id);
  const out: PhotoTask[] = [];
  const seen = new Set<string>();
  for (const s of scanned) {
    const orderId = byAmazon.get(s.amazonOrderId);
    const trackingUrl = s.trackingUrls?.[0];
    if (!s.delivered || !orderId || !trackingUrl || seen.has(orderId)) continue;
    seen.add(orderId);
    out.push({ orderId, amazonOrderId: s.amazonOrderId, trackingUrl });
    if (out.length >= MAX_PHOTO_TASKS_PER_SCAN) break;
  }
  return out;
}

/** Alıcı mesajını hangi siparişe bağlayacağımızı seçer: önce kullanıcı adı, yoksa tek aday. */
export function pickOrderForSender<T extends { buyerUsername: string | null }>(
  candidates: T[],
  senderId: string | null
): T | null {
  const sender = senderId?.trim().toLowerCase();
  if (sender) {
    const exact = candidates.filter((c) => c.buyerUsername?.toLowerCase() === sender);
    if (exact.length === 1) return exact[0];
    if (exact.length > 1) return null;
  }
  // Kullanıcı adı kaydı olmayan (eski) siparişler: yalnız tek aday varsa güvenli
  const unknown = candidates.filter((c) => !c.buyerUsername);
  return unknown.length === 1 && candidates.length === 1 ? unknown[0] : null;
}
