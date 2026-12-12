// Sipariş verildikten SONRA (ya da Kaptan elle verince) müşteriden ücret çekme yardımcısı.
// Tek transaction içinde çağrılır: önce siparişe "ücret alındı" kapısı, sonra atomik bakiye düşümü.
// Bakiye yetmezse kapı geri alınır ve tahsil edilecek tutar botChargeDueUsd'ye yazılır.

import type { Prisma } from "@prisma/client";

export type LateChargeOutcome = "paid" | "due" | "skipped";

export async function chargeLate(
  tx: Prisma.TransactionClient,
  p: { orderId: string; userId: string; chargeUsd: number; note: string }
): Promise<LateChargeOutcome> {
  const now = new Date();
  // Kapı: yalnız henüz ücret alınmamış sipariş (çift tahsilat olmasın)
  const gate = await tx.order.updateMany({
    where: { id: p.orderId, botReservedUsd: null },
    data: { botReservedUsd: p.chargeUsd, botChargeDueUsd: null, orderChargePaidAt: now },
  });
  if (gate.count === 0) return "skipped";
  const debit = await tx.user.updateMany({
    where: { id: p.userId, creditBalanceUsd: { gte: p.chargeUsd } },
    data: { creditBalanceUsd: { decrement: p.chargeUsd } },
  });
  if (debit.count === 0) {
    await tx.order.update({ where: { id: p.orderId }, data: { botReservedUsd: null, botChargeDueUsd: p.chargeUsd, orderChargePaidAt: null } });
    return "due";
  }
  await tx.creditTransaction.create({
    data: { userId: p.userId, amountUsd: -p.chargeUsd, type: "order_purchase", refId: p.orderId, note: p.note },
  });
  return "paid";
}
