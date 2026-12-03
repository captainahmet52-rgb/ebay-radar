// Kredi cüzdanı yardımcıları — ücretli AI üretimleri (reklam videosu, rakip analizi)
// aynı deseni kullanır: ATOMİK koşullu düşme (bakiye yetmezse hiçbir şey yazılmaz)
// + denetim kaydı (CreditTransaction). İade, işin kendi "refunded" bayrağıyla bir
// kez yapılır (çağıran tarafta gate).
import type { Prisma } from "@prisma/client";

type Tx = Prisma.TransactionClient;

/** Bakiye yeterliyse düşer → true; yetmezse dokunmaz → false. */
export async function debitBalance(tx: Tx, userId: string, amountUsd: number): Promise<boolean> {
  const charged = await tx.user.updateMany({
    where: { id: userId, creditBalanceUsd: { gte: amountUsd } },
    data: { creditBalanceUsd: { decrement: amountUsd } },
  });
  return charged.count > 0;
}

/** Bakiyeye ekler (iade). */
export async function creditBalance(tx: Tx, userId: string, amountUsd: number): Promise<void> {
  await tx.user.update({
    where: { id: userId },
    data: { creditBalanceUsd: { increment: amountUsd } },
  });
}

/** Denetim kaydı — negatif tutar harcama, pozitif yükleme/iade. */
export async function writeLedger(
  tx: Tx,
  entry: { userId: string; amountUsd: number; type: string; refId: string; note: string }
): Promise<void> {
  await tx.creditTransaction.create({ data: entry });
}
