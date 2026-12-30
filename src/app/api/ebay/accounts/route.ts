import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { storeLimitForUser } from "@/lib/plans";
import { getAdStats } from "@/lib/ebay/marketing";
import {
  accountAgeDays,
  recommendUploadPlan,
  usedSellingLimit,
  UNCOUNTED_LISTING_STATUSES,
  type UploadPlan,
} from "@/lib/ebay/upload-plan";
import { resolveShipFrom } from "@/lib/ebay/ship-from";

export const GET = requireAuth(async (_req, { userId }) => {
  try {
    // Token alanları HİÇBİR ZAMAN döndürülmez — sadece meta
    const [accounts, user] = await Promise.all([
      prisma.ebayAccount.findMany({
        where: { userId },
        select: {
          id: true,
          ebayUserId: true,
          ebayUsername: true,
          marketplace: true,
          isActive: true,
          activatedAt: true,
          trialEndsAt: true,
          paidUntil: true,
          tokenExpiresAt: true,
          createdAt: true,
          sellingLimitQty: true,
          sellingLimitAmount: true,
          sellingLimitCurrency: true,
          sellingLimitQtyLeft: true,
          sellingLimitAmountLeft: true,
          ebayStoreTier: true,
          ebayFreeListings: true,
          feedbackScore: true,
          ebayRegisteredAt: true,
          limitsCheckedAt: true,
          recommendedDailyUpload: true,
          dailyUploadLimit: true,
          // Mağaza kurulumu / reklam / politikalar (yalnız durum bilgisi; kimlikler gizli)
          adsEnabled: true,
          adRatePct: true,
          adCampaignId: true,
          adsSyncedAt: true,
          autoOfferEnabled: true,
          oauthScopeVersion: true,
          fulfillmentPolicyId: true,
          paymentPolicyId: true,
          returnPolicyId: true,
          merchantLocationKey: true,
          // Ürünler hangi konumdan listelensin? (TR/US)
          shipFromMode: true,
          canListFromUs: true,
          usTestAt: true,
          usTestResult: true,
          merchantLocationKeyTr: true,
          ownAddress: true,
          merchantLocationKeyOwn: true,
          policiesCheckedAt: true,
          casesSyncedAt: true,
          // Bağlantı koptu (refresh token ölü) — kartta kırmızı "yeniden bağla" durumu
          needsReauth: true,
          reauthSince: true,
        },
        orderBy: { createdAt: "desc" },
        // Kullanıcının mağaza sayısı küçüktür; yine de sınırsız çekme
        take: 200,
      }),
      prisma.user.findUnique({
        where: { id: userId },
        select: { plan: true, trialEndsAt: true, lemonSqueezySubscriptionId: true },
      }),
    ]);

    const storeLimit = user
      ? storeLimitForUser(user.plan, user.trialEndsAt, user.lemonSqueezySubscriptionId)
      : 0;
    const activeCount = accounts.filter((a) => a.isActive).length;

    // Önerilen yükleme planı (Türkçe açıklama + fiyat ipucu): tek groupBy ile aktif ilan sayıları
    const activeRows = await prisma.listing.groupBy({
      by: ["ebayAccountId"],
      // Onay bekleyen (henüz eBay'e gitmemiş) ilanlar eBay limitine sayılmaz
      where: { ebayAccountId: { in: accounts.map((a) => a.id) }, status: { notIn: [...UNCOUNTED_LISTING_STATUSES] } },
      _count: { _all: true },
      _sum: { currentQty: true },
      _avg: { currentPrice: true },
    });
    const activeById = new Map(activeRows.map((r) => [r.ebayAccountId, r._count._all]));
    const avgPriceById = new Map(activeRows.map((r) => [r.ebayAccountId, r._avg.currentPrice]));
    const listedQtyById = new Map(activeRows.map((r) => [r.ebayAccountId, r._sum.currentQty]));
    const adStats = await getAdStats(accounts.map((a) => a.id));
    const now = new Date();
    const data = accounts.map(({ adCampaignId, fulfillmentPolicyId, paymentPolicyId, returnPolicyId, merchantLocationKey, shipFromMode, canListFromUs, usTestAt, usTestResult, merchantLocationKeyTr, ownAddress, merchantLocationKeyOwn, ...a }) => {
      const usage = {
        limitQty: a.sellingLimitQty,
        limitAmount: a.sellingLimitAmount,
        limitQtyLeft: a.sellingLimitQtyLeft,
        limitAmountLeft: a.sellingLimitAmountLeft,
        activeListings: activeById.get(a.id) ?? 0,
        listedQty: listedQtyById.get(a.id),
        avgEbayPrice: avgPriceById.get(a.id) ?? null,
      };
      // Limitler henüz okunmadıysa (limitsCheckedAt yok) öneri yok — worker kullanıcı ayarına düşer
      const plan: UploadPlan | null = a.limitsCheckedAt
        ? recommendUploadPlan({
            ...usage,
            feedbackScore: a.feedbackScore,
            accountAgeDays: accountAgeDays(a.ebayRegisteredAt, now),
          })
        : null;
      const stats = adStats.get(a.id);
      return {
        ...a,
        activeListings: usage.activeListings,
        limitUsed: usedSellingLimit(usage),
        plan,
        shipFrom: {
          mode: shipFromMode,
          canListFromUs,
          current: resolveShipFrom({ shipFromMode, canListFromUs }),
          testedAt: usTestAt?.toISOString() ?? null,
          testResult: usTestResult,
          trLocationReady: Boolean(merchantLocationKeyTr),
          ownAddress,
          ownReady: Boolean(merchantLocationKeyOwn),
        },
        ads: {
          campaignReady: Boolean(adCampaignId),
          adCount: stats?.adCount ?? null,
          eligible: stats?.eligible ?? 0,
          lastDetail: stats?.lastDetail ?? null,
          lastRunAt: stats?.lastRunAt ?? null,
        },
        policies: {
          fulfillment: Boolean(fulfillmentPolicyId),
          payment: Boolean(paymentPolicyId),
          returns: Boolean(returnPolicyId),
          location: Boolean(merchantLocationKey),
        },
      };
    });

    return NextResponse.json({
      data,
      meta: { storeLimit, activeCount, plan: user?.plan ?? null },
    });
  } catch (err) {
    console.error("[ebay/accounts GET]", err);
    return NextResponse.json({ error: "Sunucu hatası" }, { status: 500 });
  }
});
