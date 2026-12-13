import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { getTopUpProvider } from "@/lib/payments/topup";

const TX_LIMIT = 50;

/** GET /api/wallet — bakiye + son 50 cüzdan hareketi (yalnızca kendi kaydı). */
export const GET = requireAuth(async (_req, { userId }) => {
  try {
    const [user, transactions] = await Promise.all([
      prisma.user.findUnique({ where: { id: userId }, select: { creditBalanceUsd: true } }),
      prisma.creditTransaction.findMany({
        where: { userId },
        orderBy: { createdAt: "desc" },
        take: TX_LIMIT,
        select: { id: true, amountUsd: true, type: true, note: true, createdAt: true },
      }),
    ]);
    return NextResponse.json({
      balanceUsd: user?.creditBalanceUsd ?? 0,
      transactions,
      topUpAvailable: getTopUpProvider() !== null,
    });
  } catch (err) {
    console.error("[wallet GET]", err);
    return NextResponse.json({ error: "Sunucu hatası" }, { status: 500 });
  }
});
