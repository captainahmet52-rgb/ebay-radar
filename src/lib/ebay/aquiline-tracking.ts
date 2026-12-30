import { prisma } from "@/lib/prisma";
import { AquilineError, assignTracking, ensureProfile, isAquilineEnabled, uploadTrackingHtml, upsertOrder } from "@/lib/aquiline";
import { isAmazonTrackingUrl } from "@/lib/extension/scan-match";
import { policyProfileFor } from "@/lib/ebay/policy-defaults";
import { InsufficientWalletError, pushTrackingToEbay, refundTrackingFee, reserveTrackingFee, type FulfillResult } from "@/lib/ebay/fulfill-order";
import { notifyInsufficientBalance } from "@/lib/admin-notify";
import { notifyCustomerLowBalance } from "@/lib/customer-notify";
import type { OwnAddress } from "@/lib/ebay/own-address";

export const AQUILINE_FEE_USD = 0.3;
type Page = { trackingUrl: string; html: string };

function checkUrl(url: string, amazonOrderId: string | null): void {
  let parsed: URL;
  try { parsed = new URL(url); } catch { throw new Error("Amazon takip adresi geçersiz"); }
  if (!amazonOrderId) throw new Error("Amazon sipariş numarası eksik");
  const id = parsed.searchParams.get("orderId") ?? parsed.searchParams.get("orderID");
  if (!isAmazonTrackingUrl(url) || !["amazon.com", "www.amazon.com"].includes(parsed.hostname) || id !== amazonOrderId) throw new Error("Amazon takip adresi bu siparişle eşleşmiyor");
}

async function upload(orderId: string, userId: string, amazonOrderId: string, page: Page) {
  const result = await uploadTrackingHtml(`lean-${userId}`, amazonOrderId, page);
  await prisma.order.update({ where: { id: orderId }, data: { aquilineUploadedAt: new Date() } });
  return result;
}

async function uploadQuietly(orderId: string, userId: string, amazonOrderId: string, page: Page): Promise<void> {
  try { await upload(orderId, userId, amazonOrderId, page); }
  catch (err) {
    console.error("[aquiline] HTML yüklenemedi", err instanceof AquilineError ? err.code : err instanceof Error ? err.name : "hata");
  }
}

export async function deliverViaAquiline(orderId: string, userId: string, page: Page): Promise<FulfillResult> {
  const order = await prisma.order.findFirst({ where: { id: orderId, userId }, include: { listing: { include: { ebayAccount: true, product: true } } } });
  if (!order) throw new Error("Sipariş bulunamadı");
  checkUrl(page.trackingUrl, order.amazonOrderId);
  if (order.fulfillmentStatus === "cancelled") throw new Error("İptal edilmiş siparişe takip eklenemez");
  if (!isAquilineEnabled()) throw new Error("Aquiline kapalı");
  const profileId = `lean-${userId}`;
  if (order.trackingNumber) {
    if (!order.ebayFulfillmentId) await pushTrackingToEbay(orderId);
    if (order.carrierCode !== "aquiline") {
      return { trackingNumber: order.trackingNumber, carrierCode: order.carrierCode ?? "" };
    }
    await uploadQuietly(orderId, userId, order.amazonOrderId!, page);
    return { trackingNumber: order.trackingNumber, carrierCode: "aquiline" };
  }
  const locked = await prisma.order.updateMany({
    where: {
      id: orderId,
      userId,
      trackingNumber: null,
      OR: [
        { aquilineClaimedAt: null },
        { aquilineClaimedAt: { lt: new Date(Date.now() - 5 * 60_000) } },
      ],
    },
    data: { aquilineClaimedAt: new Date() },
  });
  if (!locked.count) throw new Error("Takip numarası şu an alınıyor");
  const fee = order.placedBy === "bot" || order.placedBy === "operator" ? 0 : AQUILINE_FEE_USD;
  const reserved = fee === 0 || await reserveTrackingFee(userId, orderId, fee, "Aquiline takip numarası");
  if (!reserved) {
    await prisma.order.updateMany({ where: { id: orderId, userId }, data: { aquilineClaimedAt: null } });
    await notifyInsufficientBalance(userId, "takip kodu oluşturma").catch(() => {});
    await notifyCustomerLowBalance(userId, "takip kodu oluşturma", fee).catch(() => {});
    throw new InsufficientWalletError();
  }
  try {
    const own = order.listing.ebayAccount.ownAddress as unknown as OwnAddress | null;
    const fallback = policyProfileFor("EBAY_US").location;
    const addr = own
      ? {
          ...(own.addressLine1 ? { address_line1: own.addressLine1 } : {}),
          city: own.city,
          state: own.stateOrProvince,
          zip_code: own.postalCode,
          country: own.country,
        }
      : { city: fallback.city, state: fallback.stateOrProvince, zip_code: "41048", country: fallback.country };
    await ensureProfile({ profileId, label: "Lean", storeAddress: addr });
    await upsertOrder(profileId, {
      marketplaceOrderId: order.amazonOrderId!,
      trackingUrl: page.trackingUrl,
      productId: order.listing.product?.asin ?? undefined,
      sourceTracking: "Amazon",
      status: "Shipping",
    });
    const number = await assignTracking(profileId, order.amazonOrderId!, {
      trackingUrl: page.trackingUrl,
      retailer: "amazon-us",
      marketplaceHost: "www.amazon.com",
      sourceTracking: "Amazon",
      shippingAddress: {
        city: order.shipToCity ?? "",
        state: order.shipToState ?? "",
        zip_code: order.shipToZip ?? "",
        country: order.shipToCountry ?? "US",
      },
    });
    const saved = await prisma.order.updateMany({
      where: { id: orderId, trackingNumber: null },
      data: {
        trackingNumber: number,
        carrierCode: "aquiline",
        ...(order.managedStatus ? { managedStatus: "awaiting_ebay_push" } : {}),
      },
    });
    if (saved.count === 0) throw new Error("Siparişe bu sırada başka takip numarası girildi");
  } catch (err) {
    if (fee) await refundTrackingFee(userId, orderId, fee, "Aquiline takip üretimi başarısız — iade");
    await prisma.order.updateMany({ where: { id: orderId, userId }, data: { aquilineClaimedAt: null } });
    throw err;
  }
  const pushed = await pushTrackingToEbay(orderId);
  await uploadQuietly(orderId, userId, order.amazonOrderId!, page);
  return pushed;
}

export async function refreshAquilinePage(orderId: string, userId: string, page: Page) {
  const order = await prisma.order.findFirst({ where: { id: orderId, userId }, select: { carrierCode: true, amazonOrderId: true, ebayFulfillmentId: true } });
  if (!order || order.carrierCode !== "aquiline") throw new Error("Aquiline takibi bulunamadı");
  checkUrl(page.trackingUrl, order.amazonOrderId);
  if (!order.ebayFulfillmentId) await pushTrackingToEbay(orderId);
  return upload(orderId, userId, order.amazonOrderId!, page);
}
