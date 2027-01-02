import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/api-helpers";
import { getOrCreateEtsyProfileIdByUserId } from "@/lib/etsy/identity";
import { flowError } from "@/lib/etsy/route-utils";
import { extensionStatus } from "@/lib/etsy/extension-sync";
import { canForward, canShip } from "@/lib/etsy/supplier-core";
import { missingAddressFields, type ShippingAddress } from "@/lib/etsy/order-parse";
import { isShipToMoreConfigured } from "@/lib/shiptomore";

const LIST_LIMIT = 200;

/** GET /api/etsy/shop-orders — siparişler + tedarikçi durumu + ürün türleri + bakiye + eklenti durumu. */
export const GET = requireAuth(async (_req, { userId }) => {
  const profileId = await getOrCreateEtsyProfileIdByUserId(userId);
  try {
    const [orders, types, user, extension] = await Promise.all([
      prisma.etsyShopOrder.findMany({
        where: { etsyProfileId: profileId },
        orderBy: [{ orderedAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
        take: LIST_LIMIT,
        include: {
          supplierOrder: {
            select: {
              id: true,
              status: true,
              typeName: true,
              shippingUsd: true,
              costUsd: true,
              trackingNumber: true,
              carrier: true,
              error: true,
              shippedAt: true,
              files: { where: { kind: "label" }, select: { id: true } },
            },
          },
        },
      }),
      prisma.etsyProductType.findMany({ where: { active: true }, orderBy: [{ category: "asc" }, { name: "asc" }], take: 500 }),
      prisma.user.findUnique({ where: { id: userId }, select: { creditBalanceUsd: true } }),
      extensionStatus(profileId),
    ]);
    return NextResponse.json({
      shippingConfigured: isShipToMoreConfigured(),
      balanceUsd: user?.creditBalanceUsd ?? 0,
      extension,
      types: types
        .filter((t) => canForward(t) && canShip(t))
        .map((t) => ({ id: t.id, category: t.category, name: t.name, costTry: t.costTry })),
      orders: orders.map(({ address, supplierOrder, ...o }) => {
        const a = address as ShippingAddress | null;
        return {
          ...o,
          country: a?.country ?? null,
          city: a?.city ?? null,
          addressMissing: missingAddressFields(a),
          supplier: supplierOrder
            ? { ...supplierOrder, files: undefined, labelFileId: supplierOrder.files[0]?.id ?? null }
            : null,
        };
      }),
    });
  } catch (err) {
    return flowError(err, "etsy/shop-orders GET");
  }
});
