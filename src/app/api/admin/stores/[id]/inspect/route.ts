// GET /api/admin/stores/:id/inspect — ADMIN: bir mağazayı eBay API'den canlı incele.
// Token/şifre alanları ASLA dönmez. Canlı kontroller bağımsızdır (allSettled): biri düşse diğerleri döner.
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { getValidToken } from "@/lib/ebay/oauth";
import { checkPoliciesValid } from "@/lib/ebay/account";
import { getSellerStandardsProfile } from "@/lib/ebay/analytics";
import { fetchActiveListingsPage } from "@/lib/ebay/trading";

const ERR_LEN = 300;

function errText(err: unknown, max = ERR_LEN): string {
  return (err instanceof Error ? err.message : String(err)).slice(0, max);
}

function maskEmail(email: string | null | undefined): string | null {
  return email ? `${email.slice(0, 4)}…` : null;
}

type Part<T> = { ok: true; data: T } | { ok: false; error: string } | null;

/** allSettled sonucunu { ok, data | error } şekline çevirir. */
function toPart<T>(r: PromiseSettledResult<T>): Part<T> {
  return r.status === "fulfilled"
    ? { ok: true, data: r.value }
    : { ok: false, error: errText(r.reason) };
}

export const GET = requireAdmin(async (_req, { params }) => {
  try {
    const { id } = await params;
    const acc = await prisma.ebayAccount.findUnique({
      where: { id },
      select: {
        id: true,
        ebayUserId: true,
        marketplace: true,
        isActive: true,
        plan: true,
        productLimit: true,
        paidUntil: true,
        createdAt: true,
        tokenExpiresAt: true,
        fulfillmentPolicyId: true,
        fulfillmentPolicyIdFast: true,
        paymentPolicyId: true,
        returnPolicyId: true,
        policiesCheckedAt: true,
        merchantLocationKey: true,
        shipFromMode: true,
        canListFromUs: true,
        usTestAt: true,
        usTestResult: true,
        sellingLimitQty: true,
        sellingLimitAmount: true,
        sellingLimitCurrency: true,
        feedbackScore: true,
        ebayRegisteredAt: true,
        ebayStoreTier: true,
        recommendedDailyUpload: true,
        limitsCheckedAt: true,
        user: { select: { email: true } },
      },
    });
    if (!acc) return NextResponse.json({ error: "eBay hesabı bulunamadı" }, { status: 404 });

    const { user, fulfillmentPolicyId, fulfillmentPolicyIdFast, paymentPolicyId, returnPolicyId, merchantLocationKey, ...rest } = acc;
    const account = {
      ...rest,
      ownerEmail: maskEmail(user?.email),
      policies: {
        fulfillmentPolicyId: Boolean(fulfillmentPolicyId),
        fulfillmentPolicyIdFast: Boolean(fulfillmentPolicyIdFast),
        paymentPolicyId: Boolean(paymentPolicyId),
        returnPolicyId: Boolean(returnPolicyId),
      },
      merchantLocationKeyPresent: Boolean(merchantLocationKey),
    };

    // DB ilan sayıları (canlı eBay çağrısından bağımsız)
    const grouped = await prisma.listing.groupBy({
      by: ["status"],
      where: { ebayAccountId: id },
      _count: { _all: true },
    });
    const byStatus: Record<string, number> = {};
    let total = 0;
    for (const g of grouped) {
      byStatus[g.status] = g._count._all;
      total += g._count._all;
    }

    // Token — başarısızsa canlı kontroller atlanır
    let accessToken: string | null = null;
    let token: { ok: boolean; error?: string };
    try {
      accessToken = await getValidToken(id);
      token = { ok: true };
    } catch (err) {
      token = { ok: false, error: errText(err, 200) };
    }

    const skipped = { ok: false as const, error: "Token geçersiz — canlı kontrol atlandı" };
    let policies: Part<Awaited<ReturnType<typeof checkPoliciesValid>>> = skipped;
    let sellerStandards: Part<Awaited<ReturnType<typeof getSellerStandardsProfile>>> = skipped;
    let ebayActive: Part<{ ack: string; totalEntries: number | null; errors: string[] }> = skipped;

    if (accessToken) {
      const [p, s, a] = await Promise.allSettled([
        checkPoliciesValid(id),
        getSellerStandardsProfile(id, acc.marketplace),
        fetchActiveListingsPage({ accessToken, marketplace: acc.marketplace, pageNumber: 1, entriesPerPage: 1 }),
      ]);
      policies = toPart(p);
      sellerStandards = toPart(s);
      const active = toPart(a);
      ebayActive = active && active.ok
        ? { ok: true, data: { ack: active.data.ack, totalEntries: active.data.totalEntries, errors: active.data.errors.map((e) => e.slice(0, ERR_LEN)) } }
        : active;
    }

    return NextResponse.json({
      data: { account, token, policies, sellerStandards, ebayActive, dbListings: { byStatus, total } },
    });
  } catch (err) {
    console.error("[admin/stores/:id/inspect GET]", err instanceof Error ? err.message : "hata");
    return NextResponse.json({ error: "Sunucu hatası" }, { status: 500 });
  }
});
