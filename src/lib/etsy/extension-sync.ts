// Etsy eklentisinden (satıcının VDS'i) gelen sinyal ve siparişler.
// Eklenti kendini mağazanın client_id'siyle tanıtır (EtsyFlow stores.client_id).

import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { etsyflowAdmin } from "@/lib/etsyflow";
import { parseEtsyOrders, shapeOf } from "@/lib/etsy/order-parse";

/** Panelde "bağlı" sayılmak için son sinyalin en fazla bu kadar eski olması gerekir. */
export const EXTENSION_ONLINE_MS = 30 * 60 * 1000;

interface StoreRef {
  id: string;
  userId: string;
  name: string | null;
}

async function storeByClientId(clientId: string): Promise<StoreRef | null> {
  const { data, error } = await etsyflowAdmin()
    .from("stores")
    .select("id, user_id, name")
    .eq("client_id", clientId)
    .maybeSingle();
  if (error || !data) return null;
  return { id: String(data.id), userId: String(data.user_id), name: data.name ? String(data.name) : null };
}

/** Eklenti sinyali. Bilinmeyen client_id → null (kayıt açılmaz). */
export async function recordPing(clientId: string, version: string | null, error: string | null): Promise<StoreRef | null> {
  const store = await storeByClientId(clientId);
  if (!store) return null;
  const data = { etsyStoreId: store.id, etsyProfileId: store.userId, version, seenAt: new Date(), lastError: error };
  await prisma.etsyExtensionPing.upsert({ where: { clientId }, create: { clientId, ...data }, update: data });
  return store;
}

/** Ham Etsy sipariş verisini ayrıştırıp kaydeder. Dönen: kaydedilen sipariş sayısı. */
export async function ingestOrders(clientId: string, version: string | null, payload: unknown): Promise<number | null> {
  const store = await recordPing(clientId, version, null);
  if (!store) return null;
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
