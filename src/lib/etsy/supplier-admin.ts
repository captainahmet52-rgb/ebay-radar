// Etsy tedarikçi akışı — admin tarafı: tedarikçi atama, sipariş aktarma, iptal + iade.

import { prisma } from "@/lib/prisma";
import { OPEN_STATUSES } from "@/lib/etsy/supplier-core";
import { SupplierFlowError, refundShipping } from "@/lib/etsy/supplier-orders";
import { cancelShipment } from "@/lib/shiptomore";

export async function listSuppliers() {
  const suppliers = await prisma.user.findMany({
    where: { role: "supplier" },
    select: { id: true, email: true, supplierCategory: true },
    orderBy: { email: "asc" },
    take: 200,
  });
  const open = await prisma.etsySupplierOrder.groupBy({
    by: ["supplierUserId"],
    where: { status: { in: OPEN_STATUSES } },
    _count: { _all: true },
  });
  const counts = new Map(open.map((o) => [o.supplierUserId, o._count._all]));
  return suppliers.map((s) => ({ ...s, openOrders: counts.get(s.id) ?? 0 }));
}

/** Kayıtlı kullanıcıyı tedarikçi yapar (admin hesapları dönüştürülmez). */
export async function makeSupplier(email: string, category: string): Promise<void> {
  const user = await prisma.user.findUnique({ where: { email: email.trim().toLowerCase() }, select: { id: true, role: true } });
  if (!user) throw new SupplierFlowError("Bu e-postayla kayıtlı kullanıcı yok — önce siteye üye olmalı", 404);
  if (user.role === "admin") throw new SupplierFlowError("Admin hesabı tedarikçi yapılamaz");
  await prisma.user.update({ where: { id: user.id }, data: { role: "supplier", supplierCategory: category } });
}

/** Tedarikçiliği kaldırır; açık siparişi varsa önce aktarılmalı. */
export async function removeSupplier(userId: string): Promise<void> {
  const open = await prisma.etsySupplierOrder.count({ where: { supplierUserId: userId, status: { in: OPEN_STATUSES } } });
  if (open > 0) throw new SupplierFlowError(`Önce açık ${open} siparişi başka tedarikçiye aktar`, 409);
  await prisma.user.updateMany({ where: { id: userId, role: "supplier" }, data: { role: "user", supplierCategory: null } });
}

export async function adminOrders() {
  return prisma.etsySupplierOrder.findMany({
    orderBy: { createdAt: "desc" },
    take: 200,
    select: {
      id: true,
      productTitle: true,
      category: true,
      typeName: true,
      status: true,
      shippingUsd: true,
      shippingChargedUsd: true,
      costUsd: true,
      chargedUsd: true,
      trackingNumber: true,
      shipmentId: true,
      error: true,
      createdAt: true,
      supplierUserId: true,
      seller: { select: { email: true } },
      supplier: { select: { email: true } },
    },
  });
}

export async function reassignOrder(id: string, supplierUserId: string): Promise<void> {
  const target = await prisma.user.findUnique({ where: { id: supplierUserId }, select: { role: true } });
  if (target?.role !== "supplier") throw new SupplierFlowError("Seçilen kişi tedarikçi değil");
  const res = await prisma.etsySupplierOrder.updateMany({
    where: { id, status: { in: OPEN_STATUSES } },
    data: { supplierUserId, status: "sent" },
  });
  if (res.count === 0) throw new SupplierFlowError("Yalnız tedarikçideki açık sipariş aktarılabilir", 409);
}

/**
 * İptal: gönderi kargo sisteminde iptal edilmeye çalışılır, satıcıya kargo + tedarikçi
 * ücreti iade edilir (her biri tek sefer — kendi kapısıyla).
 */
export async function cancelOrder(id: string): Promise<{ refundUsd: number; shipmentCancelled: boolean }> {
  const row = await prisma.etsySupplierOrder.findUnique({
    where: { id },
    select: { status: true, shipmentId: true, sellerUserId: true, chargedUsd: true, productTitle: true },
  });
  if (!row) throw new SupplierFlowError("Sipariş bulunamadı", 404);
  if (row.status === "shipped" || row.status === "cancelled") {
    throw new SupplierFlowError("Kargolanmış ya da iptal edilmiş sipariş iptal edilemez", 409);
  }
  let shipmentCancelled = !row.shipmentId;
  if (row.shipmentId) {
    shipmentCancelled = await cancelShipment(row.shipmentId).then(
      () => true,
      (err: Error) => {
        console.warn(`[etsy-supplier] gönderi iptal edilemedi ${row.shipmentId}: ${err.message}`);
        return false;
      }
    );
  }
  const gate = await prisma.etsySupplierOrder.updateMany({ where: { id, status: row.status }, data: { status: "cancelled" } });
  if (gate.count === 0) throw new SupplierFlowError("Sipariş az önce değişti", 409);

  const shippingRefund = await refundShipping(id, "sipariş iptal");
  const productRefund = await prisma.$transaction(async (tx) => {
    const amount = row.chargedUsd ?? 0;
    if (amount <= 0) return 0;
    const g = await tx.etsySupplierOrder.updateMany({ where: { id, chargedUsd: amount }, data: { chargedUsd: null } });
    if (g.count === 0) return 0;
    await tx.user.update({ where: { id: row.sellerUserId }, data: { creditBalanceUsd: { increment: amount } } });
    await tx.creditTransaction.create({
      data: { userId: row.sellerUserId, amountUsd: amount, type: "refund", refId: id, note: `Etsy tedarikçi iadesi — ${row.productTitle}`.slice(0, 200) },
    });
    return amount;
  });
  return { refundUsd: shippingRefund + productRefund, shipmentCancelled };
}
