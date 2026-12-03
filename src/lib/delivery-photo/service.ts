// TESLİM FOTOĞRAFI — veritabanı + eBay tarafı.
//
//  1. Tarama: eklenti "teslim edildi" görünen Amazon siparişlerini yollar →
//     photoTasksFor… fotoğrafı henüz olmayan (ve 3 kez boş dönmemiş) siparişleri seçer.
//  2. Eklenti takip sayfasında fotoğrafı bulur → saveDeliveryPhoto (JPEG baytları saklanır;
//     Amazon'un görsel adresi süreli olduğu için adres değil dosya tutulur).
//     Bulamazsa recordPhotoMiss.
//  3. Alıcı "paket gelmedi" yazınca (buyer-messages.ts) tryDeliveryPhotoReply:
//     fotoğraf bir kez eBay Picture Services'e yüklenir, alıcıya mesajla gönderilir.
//  4. Alıcı doğrudan "ürün gelmedi" vakası (INR) açarsa (inquiries.ts) answerInquiryWithPhoto:
//     fotoğraf eBay mesajıyla, açıklama vakanın içine yazılır.
import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { SITE } from "@/lib/site";
import { replyToQuestion, sendMessageToPartner, uploadSiteHostedPicture } from "@/lib/ebay/trading";
import type { ParsedMemberMessage } from "@/lib/ebay/trading-parser";
import {
  MAX_PHOTO_TRIES,
  PHOTO_MAX_AGE_DAYS,
  buildInquiryReply,
  buildPhotoReply,
  decodeJpegDataUrl,
  pickOrderForSender,
  pickPhotoTasks,
  type PhotoTask,
  type ScannedDelivery,
} from "@/lib/delivery-photo/core";

const DAY_MS = 24 * 60 * 60 * 1000;

function deliveredIds(scanned: ScannedDelivery[]): string[] {
  return scanned.filter((s) => s.delivered && s.trackingUrls?.length).map((s) => s.amazonOrderId);
}

const PHOTO_PENDING = {
  deliveryPhoto: { is: null },
  deliveryPhotoTries: { lt: MAX_PHOTO_TRIES },
} as const;

/** Müşteri eklentisi: kendi Amazon hesabındaki teslim edilmiş siparişleri. */
export async function photoTasksForUser(userId: string, scanned: ScannedDelivery[]): Promise<PhotoTask[]> {
  const ids = deliveredIds(scanned);
  if (!ids.length) return [];
  const orders = await prisma.order.findMany({
    where: { userId, amazonOrderId: { in: ids }, ...PHOTO_PENDING },
    select: { id: true, amazonOrderId: true },
  });
  return pickPhotoTasks(scanned, orders);
}

/** Sipariş botu: şirket Amazon hesabından verilen siparişler (botClaimedAt dolu). */
export async function photoTasksForBot(scanned: ScannedDelivery[]): Promise<PhotoTask[]> {
  const ids = deliveredIds(scanned);
  if (!ids.length) return [];
  const orders = await prisma.order.findMany({
    where: { botClaimedAt: { not: null }, amazonOrderId: { in: ids }, ...PHOTO_PENDING },
    select: { id: true, amazonOrderId: true },
  });
  return pickPhotoTasks(scanned, orders);
}

export interface PhotoInput {
  image: string;
  deliveredLine?: string | null;
  location?: string | null;
}

/** Eklentinin bulduğu fotoğrafı kaydeder. Geçersiz görsel → false. */
export async function saveDeliveryPhoto(orderId: string, input: PhotoInput): Promise<boolean> {
  const image = decodeJpegDataUrl(input.image);
  if (!image) return false;
  const data = {
    image,
    deliveredLine: input.deliveredLine?.slice(0, 200) ?? null,
    location: input.location?.slice(0, 200) ?? null,
  };
  await prisma.deliveryPhoto.upsert({
    where: { orderId },
    create: { orderId, token: randomBytes(24).toString("base64url"), ...data },
    // Yeni fotoğraf gelirse eski EPS kopyası geçersiz
    update: { ...data, epsUrl: null },
  });
  return true;
}

/** Takip sayfasında fotoğraf bulunamadı — 3 denemeden sonra bir daha aranmaz. */
export async function recordPhotoMiss(orderId: string): Promise<void> {
  await prisma.order.update({ where: { id: orderId }, data: { deliveryPhotoTries: { increment: 1 } } });
}

/** eBay'in görseli indireceği herkese açık (tahmin edilemez) adres. */
export function photoPublicUrl(token: string): string {
  return `${SITE.url}/api/delivery-photo/${token}`;
}

interface PhotoRow {
  id: string;
  token: string;
  epsUrl: string | null;
  deliveredLine: string | null;
  location: string | null;
}

/** Bu mağazada, bu ilanda, bu alıcıya ait ve teslim fotoğrafı olan sipariş. */
async function findPhotoOrder(
  ebayAccountId: string,
  itemId: string,
  buyer: string | null
): Promise<{ orderId: string; photo: PhotoRow } | null> {
  const candidates = await prisma.order.findMany({
    where: {
      listing: { ebayAccountId, ebayListingId: itemId },
      deliveryPhoto: { isNot: null },
      createdAt: { gte: new Date(Date.now() - PHOTO_MAX_AGE_DAYS * DAY_MS) },
    },
    select: {
      id: true,
      buyerUsername: true,
      deliveryPhoto: { select: { id: true, token: true, epsUrl: true, deliveredLine: true, location: true } },
    },
    take: 20,
  });
  const order = pickOrderForSender(candidates, buyer);
  return order?.deliveryPhoto ? { orderId: order.id, photo: order.deliveryPhoto } : null;
}

/** Fotoğrafı bir kez eBay Picture Services'e yükler; sonraki gönderimlerde aynı adres. */
async function ensureEpsUrl(photo: PhotoRow, marketplace: string, accessToken: string): Promise<string> {
  if (photo.epsUrl) return photo.epsUrl;
  const up = await uploadSiteHostedPicture(marketplace, accessToken, photoPublicUrl(photo.token));
  if (!up.ok || !up.fullUrl) throw new Error(`Fotoğraf eBay'e yüklenemedi: ${up.errors.join("; ")}`);
  await prisma.deliveryPhoto.update({ where: { id: photo.id }, data: { epsUrl: up.fullUrl } });
  return up.fullUrl;
}

function langOf(marketplace: string): "en" | "de" {
  return marketplace === "EBAY_DE" ? "de" : "en";
}

function errText(err: unknown): string {
  return (err instanceof Error ? err.message : String(err)).slice(0, 300);
}

export type PhotoReplyResult =
  | { sent: true; reply: string; orderId: string }
  | { sent: false; reason: "no_photo" | "failed"; error?: string };

/** "Paket gelmedi" diyen alıcıya teslim fotoğrafını eBay mesajıyla gönderir. */
export async function tryDeliveryPhotoReply(args: {
  ebayAccountId: string;
  marketplace: string;
  accessToken: string;
  msg: ParsedMemberMessage;
}): Promise<PhotoReplyResult> {
  const { msg } = args;
  if (!msg.itemId || !msg.senderId) return { sent: false, reason: "no_photo" };
  const found = await findPhotoOrder(args.ebayAccountId, msg.itemId, msg.senderId);
  if (!found) return { sent: false, reason: "no_photo" };

  try {
    const epsUrl = await ensureEpsUrl(found.photo, args.marketplace, args.accessToken);
    const reply = buildPhotoReply(langOf(args.marketplace), found.photo.deliveredLine, found.photo.location);
    const ack = await replyToQuestion(args.marketplace, args.accessToken, {
      itemId: msg.itemId,
      parentMessageId: msg.messageId,
      recipientId: msg.senderId,
      body: reply,
      media: { name: "Delivery photo", url: epsUrl },
    });
    if (ack.ack !== "Success" && ack.ack !== "Warning") {
      return { sent: false, reason: "failed", error: ack.errors.join("; ").slice(0, 300) };
    }
    await prisma.deliveryPhoto.update({ where: { id: found.photo.id }, data: { sentAt: new Date() } });
    return { sent: true, reply, orderId: found.orderId };
  } catch (err) {
    return { sent: false, reason: "failed", error: errText(err) };
  }
}

export type InquiryAnswer =
  | { answered: true; photoSent: boolean; reply: string; orderId: string }
  | { answered: false; reason: "no_photo" | "failed"; error?: string };

/**
 * INR vakası: fotoğrafı eBay mesajıyla (vakaya görsel eklenemiyor) yollar, sonra vakanın
 * içine açıklamayı yazar. Fotoğraf mesajı başarısız olsa da vaka cevaplanır.
 */
export async function answerInquiryWithPhoto(args: {
  ebayAccountId: string;
  marketplace: string;
  accessToken: string;
  inquiryId: string;
  itemId: string | null;
  buyer: string | null;
  sendToInquiry: (content: string) => Promise<void>;
}): Promise<InquiryAnswer> {
  if (!args.itemId) return { answered: false, reason: "no_photo" };
  const found = await findPhotoOrder(args.ebayAccountId, args.itemId, args.buyer);
  if (!found) return { answered: false, reason: "no_photo" };
  const lang = langOf(args.marketplace);

  let photoSent = false;
  if (args.buyer) {
    try {
      const epsUrl = await ensureEpsUrl(found.photo, args.marketplace, args.accessToken);
      const ack = await sendMessageToPartner(args.marketplace, args.accessToken, {
        itemId: args.itemId,
        recipientId: args.buyer,
        subject: lang === "de" ? "Zustellfoto Ihres Pakets" : "Delivery photo of your package",
        body: buildPhotoReply(lang, found.photo.deliveredLine, found.photo.location),
        media: { name: "Delivery photo", url: epsUrl },
      });
      photoSent = ack.ack === "Success" || ack.ack === "Warning";
    } catch {
      photoSent = false; // vaka yine de cevaplanır
    }
  }

  const reply = buildInquiryReply(lang, found.photo.deliveredLine, found.photo.location, photoSent);
  try {
    await args.sendToInquiry(reply);
  } catch (err) {
    return { answered: false, reason: "failed", error: errText(err) };
  }
  if (photoSent) {
    await prisma.deliveryPhoto.update({ where: { id: found.photo.id }, data: { sentAt: new Date() } });
  }
  return { answered: true, photoSent, reply, orderId: found.orderId };
}
