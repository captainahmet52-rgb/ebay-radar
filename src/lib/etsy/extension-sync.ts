// Etsy eklentisinden (satıcının VDS'i) gelen sinyal ve siparişler.
// Eklenti mağazayı client_id ile (EtsyStore.clientId) seçer, kimliğini ise satıcının
// Lean'den aldığı eklenti anahtarıyla kanıtlar: anahtar ile mağaza aynı satıcıya ait olmalı.

import type { Prisma } from "@prisma/client";
import extensionManifest from "../../../public/etsy-extension/manifest.json";
import { prisma } from "@/lib/prisma";
import { parseEtsyOrders, shapeOf } from "@/lib/etsy/order-parse";
import {
  extensionKeyHint,
  generateExtensionKey,
  hashExtensionKey,
  isOlderVersion,
  isWellFormedKey,
} from "@/lib/etsy/extension-key-core";

/** Panelde "bağlı" sayılmak için son sinyalin en fazla bu kadar eski olması gerekir. */
export const EXTENSION_ONLINE_MS = 30 * 60 * 1000;

export interface StoreRef {
  id: string;
  userId: string;
  name: string | null;
}

async function storeByClientId(clientId: string): Promise<StoreRef | null> {
  const store = await prisma.etsyStore.findUnique({ where: { clientId }, select: { id: true, user: { select: { etsyProfileId: true } }, name: true } });
  if (!store?.user.etsyProfileId) return null;
  return { id: store.id, userId: store.user.etsyProfileId, name: store.name };
}

/** Son kullanım zamanı en fazla bu sıklıkla yazılır (her sinyalde DB yazmamak için). */
const KEY_TOUCH_MS = 10 * 60 * 1000;

/**
 * Anahtar + client_id doğrulaması. Anahtar geçersizse ya da mağaza anahtarın sahibine
 * ait değilse null döner (hangisi olduğu dışarı söylenmez).
 */
export async function authorizeExtension(key: string | null, clientId: string): Promise<StoreRef | null> {
  if (!isWellFormedKey(key)) return null;
  const row = await prisma.etsyExtensionKey.findUnique({ where: { keyHash: hashExtensionKey(key) } });
  if (!row) return null;
  const store = await storeByClientId(clientId);
  if (!store || store.userId !== row.etsyProfileId) return null;
  if (!row.lastUsedAt || Date.now() - row.lastUsedAt.getTime() > KEY_TOUCH_MS) {
    await prisma.etsyExtensionKey.update({ where: { etsyProfileId: row.etsyProfileId }, data: { lastUsedAt: new Date() } });
  }
  return store;
}

/** Yeni anahtar üretir (eskisi geçersiz olur). Düz anahtar yalnız burada döner. */
export async function issueExtensionKey(etsyProfileId: string): Promise<string> {
  const key = generateExtensionKey();
  const data = { keyHash: hashExtensionKey(key), keyHint: extensionKeyHint(key), createdAt: new Date(), lastUsedAt: null };
  await prisma.etsyExtensionKey.upsert({ where: { etsyProfileId }, create: { etsyProfileId, ...data }, update: data });
  return key;
}

export async function extensionKeyInfo(etsyProfileId: string) {
  return prisma.etsyExtensionKey.findUnique({
    where: { etsyProfileId },
    select: { keyHint: true, createdAt: true, lastUsedAt: true },
  });
}

/** Eklenti sinyali (mağaza önceden doğrulanmış olmalı). */
export async function recordPing(store: StoreRef, clientId: string, version: string | null, error: string | null): Promise<void> {
  const data = { etsyStoreId: store.id, etsyProfileId: store.userId, version, seenAt: new Date(), lastError: error };
  await prisma.etsyExtensionPing.upsert({ where: { clientId }, create: { clientId, ...data }, update: data });
}

/** Ham Etsy sipariş verisini ayrıştırıp kaydeder. Dönen: kaydedilen sipariş sayısı. */
export async function ingestOrders(store: StoreRef, clientId: string, version: string | null, payload: unknown): Promise<number> {
  await recordPing(store, clientId, version, null);
  const orders = parseEtsyOrders(payload);
  for (const o of orders) {
    const fields = {
      etsyProfileId: store.userId,
      storeName: store.name,
      buyerName: o.buyerName,
      total: o.total,
      currency: o.currency,
      productTitle: o.productTitle,
      productImage: o.productImage,
      listingId: o.listingId,
      quantity: o.quantity,
      etsyStatus: o.etsyStatus,
      orderedAt: o.orderedAt,
    };
    const address = o.address ? (o.address as unknown as Prisma.InputJsonValue) : undefined;
    await prisma.etsyShopOrder.upsert({
      where: { etsyStoreId_receiptId: { etsyStoreId: store.id, receiptId: o.receiptId } },
      create: { ...fields, etsyStoreId: store.id, receiptId: o.receiptId, address },
      // Yeni veride adres yoksa eskisini silme
      update: address ? { ...fields, address } : fields,
    });
  }
  await prisma.etsyExtensionPing.update({
    where: { clientId },
    data: {
      lastOrdersAt: new Date(),
      lastOrdersCount: orders.length,
      // Yalnız YAPI (anahtar adları) saklanır, müşteri bilgisi değil
      lastShape: shapeOf(payload) as Prisma.InputJsonValue,
    },
  });
  return orders.length;
}

/** Son 30 günde görülen eklentilerden biri eskiyse yeni sürüm numarası, hepsi güncelse null. */
export async function extensionUpdateFor(etsyProfileId: string): Promise<string | null> {
  const pings = await prisma.etsyExtensionPing.findMany({
    where: { etsyProfileId, seenAt: { gt: new Date(Date.now() - 30 * 86_400_000) } },
    select: { version: true },
    take: 50,
  });
  return pings.some((p) => isOlderVersion(p.version, extensionManifest.version)) ? extensionManifest.version : null;
}

/** Satıcının mağazalarındaki eklenti durumu. */
export async function extensionStatus(etsyProfileId: string) {
  const pings = await prisma.etsyExtensionPing.findMany({
    where: { etsyProfileId },
    select: { etsyStoreId: true, version: true, seenAt: true, lastOrdersAt: true, lastError: true },
    take: 50,
  });
  const now = Date.now();
  return pings.map((p) => ({ ...p, online: now - p.seenAt.getTime() < EXTENSION_ONLINE_MS }));
}
