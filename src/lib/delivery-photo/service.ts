// TESLİM FOTOĞRAFI — veritabanı + eBay tarafı.
//
//  1. Tarama: eklenti "teslim edildi" görünen Amazon siparişlerini yollar →
//     photoTasksFor… fotoğrafı henüz olmayan (ve 3 kez boş dönmemiş) siparişleri seçer.
//  2. Eklenti takip sayfasında fotoğrafı bulur → saveDeliveryPhoto (JPEG baytları saklanır;
//     Amazon'un görsel adresi süreli olduğu için adres değil dosya tutulur).
//     Bulamazsa recordPhotoMiss.
//  3. Alıcı "paket gelmedi" yazınca (buyer-messages.ts) tryDeliveryPhotoReply:
//     fotoğraf bir kez eBay Picture Services'e yüklenir, alıcıya mesajla gönderilir.
import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { SITE } from "@/lib/site";
import { replyToQuestion, uploadSiteHostedPicture } from "@/lib/ebay/trading";
import type { ParsedMemberMessage } from "@/lib/ebay/trading-parser";
import {
  MAX_PHOTO_TRIES,
  PHOTO_MAX_AGE_DAYS,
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

  const candidates = await prisma.order.findMany({
    where: {
      listing: { ebayAccountId: args.ebayAccountId, ebayListingId: msg.itemId },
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
  const order = pickOrderForSender(candidates, msg.senderId);
  const photo = order?.deliveryPhoto;
  if (!order || !photo) return { sent: false, reason: "no_photo" };

  try {
    let epsUrl = photo.epsUrl;
    if (!epsUrl) {
      const up = await uploadSiteHostedPicture(args.marketplace, args.accessToken, photoPublicUrl(photo.token));
      if (!up.ok || !up.fullUrl) {
        return { sent: false, reason: "failed", error: `Fotoğraf eBay'e yüklenemedi: ${up.errors.join("; ")}`.slice(0, 300) };
      }
      epsUrl = up.fullUrl;
      await prisma.deliveryPhoto.update({ where: { id: photo.id }, data: { epsUrl } });
    }

    const reply = buildPhotoReply(
      args.marketplace === "EBAY_DE" ? "de" : "en",
      photo.deliveredLine,
      photo.location
    );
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
    await prisma.deliveryPhoto.update({ where: { id: photo.id }, data: { sentAt: new Date() } });
    return { sent: true, reply, orderId: order.id };
  } catch (err) {
    return { sent: false, reason: "failed", error: (err instanceof Error ? err.message : String(err)).slice(0, 300) };
  }
}
