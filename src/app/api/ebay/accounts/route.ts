import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { storeLimitForUser } from "@/lib/plans";
import { accountAgeDays, recommendUploadPlan, type UploadPlan } from "@/lib/ebay/upload-plan";

export const GET = requireAuth(async (_req, { userId }) => {
  try {
    // Token alanları HİÇBİR ZAMAN döndürülmez — sadece meta
    const [accounts, user] = await Promise.all([
      prisma.ebayAccount.findMany({
        where: { userId },
        select: {
          id: true,
          ebayUserId: true,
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
          feedbackScore: true,
          ebayRegisteredAt: true,
          limitsCheckedAt: true,
          recommendedDailyUpload: true,
          dailyUploadLimit: true,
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
      where: { ebayAccountId: { in: accounts.map((a) => a.id) }, status: { not: "ended" } },
      _count: { _all: true },
    });
    const activeById = new Map(activeRows.map((r) => [r.ebayAccountId, r._count._all]));
    const now = new Date();
    const data = accounts.map((a) => {
      // Limitler henüz okunmadıysa (limitsCheckedAt yok) öneri yok — worker kullanıcı ayarına düşer
      const plan: UploadPlan | null = a.limitsCheckedAt
        ? recommendUploadPlan({
            limitQty: a.sellingLimitQty,
            limitAmount: a.sellingLimitAmount,
            feedbackScore: a.feedbackScore,
            accountAgeDays: accountAgeDays(a.ebayRegisteredAt, now),
            activeListings: activeById.get(a.id) ?? 0,
          })
        : null;
      return { ...a, activeListings: activeById.get(a.id) ?? 0, plan };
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
